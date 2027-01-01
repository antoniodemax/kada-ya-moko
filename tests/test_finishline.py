"""Finish Line: one project at a time, and steps only count when commits show them."""

import base64
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from coworker.finishline import FinishLine, FinishLineError
from coworker.server.app import create_app
from coworker.server.manager import SessionManager
from tests.test_server import ScriptedProvider

REPO = "me/shop"


class FakeGitHub:
    def __init__(self):
        self.new_commits = []
        self.opened = []
        self.history = {}  # file -> its commits

    def __call__(self, path):
        repo = {"full_name": REPO, "name": "shop", "description": "A shop", "default_branch": "main",
                "created_at": "2026-01-01T00:00:00Z", "pushed_at": "2026-01-02T00:00:00Z"}
        if path == "/user":
            return {"data": {"login": "Me"}}
        if path.startswith("/user/repos"):
            return {"data": [repo, {**repo, "full_name": "me/copy", "fork": True}]}
        if "/commits?since=" in path:
            return {"data": self.new_commits}
        if "/commits/" in path:
            self.opened.append(path)
            return {"data": {"files": [{"filename": "cart.js", "additions": 3, "deletions": 0, "patch": "+total"}]}}
        if "/contents/" in path:
            name = path.split("/contents/")[1]
            return {"data": {"content": base64.b64encode(b"list(products)").decode()}} if name in self.history else {"error": "HTTP 404"}
        if "/commits?path=" in path:
            return {"data": self.history.get(path.split("path=")[1].split("&")[0].replace("%2F", "/"), [])}
        if "/commits?" in path or "/git/trees/" in path:
            return {"error": "HTTP 409"}  # what GitHub says for an empty repository
        if path.endswith("/readme"):
            return {"data": {"content": base64.b64encode(b"Sells mangoes").decode()}}
        return {"data": repo}


@pytest.fixture
def line(tmp_path):
    github = FakeGitHub()
    asked = []
    answers = []
    files = {}  # box title -> the files the AI says show it

    def ask(instructions, facts):
        asked.append((instructions, facts))
        if "into a checklist" in instructions:
            boxes = [{"title": t, "files": files.get(t)} for t in ("Products show", "Cart has a total", "Orders arrive", " ")]
            return json.dumps({"boxes": [*boxes, 7]})
        return answers.pop(0) if answers else json.dumps({"title": "Add a total", "detail": "In cart.js"})

    made = FinishLine(tmp_path / "f.json", github, ask, lambda: True)
    made.fake, made.asked, made.answers, made.files = github, asked, answers, files
    return made


def _commit(sha="abc1234def", message="Add total", at=None, by="me", parents=1):
    when = {"date": (at or datetime.now(timezone.utc) + timedelta(seconds=5)).strftime("%Y-%m-%dT%H:%M:%SZ")}
    return {
        "sha": sha, "commit": {"message": message, "author": when, "committer": when},
        "author": {"login": by} if by else None, "parents": [{"sha": str(n)} for n in range(parents)],
    }


def _judge(ticks=(), done=False, message="Seen"):
    return json.dumps({"ticks": [{"box": b, "commit": c} for b, c in ticks], "step_done": done, "message": message})


def test_lists_own_projects_only(line):
    assert [p["repo"] for p in line.overview()["projects"]] == [REPO]


def test_choosing_gives_a_step_from_the_real_project(line):
    view = line.choose(REPO, "People can buy")
    assert view["active"]["step"]["title"] == "Add a total" and view["active"]["progress"] == 0
    assert [b["title"] for b in view["active"]["boxes"]] == ["Products show", "Cart has a total", "Orders arrive"]
    assert "Open box to work on: Products show" in line.asked[1][1]
    assert "Sells mangoes" in line.asked[0][1] and "People can buy" in line.asked[0][1]


def test_a_second_project_is_refused(line):
    line.choose(REPO, "People can buy")
    with pytest.raises(FinishLineError, match="Finish shop first"):
        line.choose(REPO, "Something else")


def test_no_commits_means_not_done_and_the_ai_is_not_asked(line):
    line.choose(REPO, "People can buy")
    view = line.check()
    assert view["result"] == {"done": False, "commits": 0, "message": "", "ticked": [], "others": 0}
    assert len(line.asked) == 2 and view["active"]["steps_done"] == []


def test_commits_are_judged(line):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit()]
    line.answers[:] = [_judge()]
    assert line.check()["active"]["steps_done"] == []
    line.answers[:] = ["Sure! " + _judge([(1, "abc1234")], done=True), '{"title": "Next"}']
    view = line.check()
    assert view["result"]["done"] and view["active"]["step"]["title"] == "Next"
    assert [s["title"] for s in view["active"]["steps_done"]] == ["Add a total"]
    assert "cart.js" in line.asked[-2][1]
    box = view["active"]["boxes"][0]
    assert box["at"] and box["commit"] == {"sha": "abc1234def", "title": "Add total"}
    assert view["active"]["progress"] == 33 and view["days"][-1]["commits"] == 1


def test_work_already_there_is_ticked_from_the_code_and_a_real_commit(line):
    line.fake.history = {"src/shop.js": [_commit("aaaaaaa1", "List products")]}
    line.files.update({"Products show": ["src/shop.js"], "Cart has a total": ["src/shop.js", "gone.js"], "Orders arrive": "junk"})
    line.answers[:] = [_judge([(1, "aaaaaaa"), (2, "fffffff")])]  # the second commit is made up
    view = line.choose(REPO, "People can buy")
    assert [b["commit"] and b["commit"]["title"] for b in view["active"]["boxes"]] == ["List products", None, None]
    assert "list(products)" in line.asked[1][1] and "gone.js" not in line.asked[1][1]
    assert "Open box to work on: Cart has a total" in line.asked[-1][1]


def test_a_project_that_is_already_done_can_be_closed(line):
    line.fake.history = {"src/shop.js": [_commit("aaaaaaa1", "List products")]}
    line.files["Products show"] = ["src/shop.js"]
    line.answers[:] = [_judge([(n, "aaaaaaa") for n in (1, 2, 3)])]
    view = line.choose(REPO, "People can buy")
    assert view["active"]["progress"] == 100 and view["active"]["step"] is None
    assert line.finish()["finished"][0]["name"] == "shop"


def test_a_project_finished_earlier_is_added_only_when_all_of_it_is_proved(line):
    line.fake.history = {"src/shop.js": [_commit("aaaaaaa1", "List products")]}
    line.files["Products show"] = ["src/shop.js"]
    line.answers[:] = [_judge([(1, "aaaaaaa")])]
    with pytest.raises(FinishLineError, match="1 of 3. Still to prove: Cart has a total; Orders arrive"):
        line.prove(REPO, "People can buy")
    assert line.overview()["finished"] == []
    line.answers[:] = [_judge([(n, "aaaaaaa") for n in (1, 2, 3)])]
    view = line.prove(REPO, "People can buy")
    assert view["active"] is None and view["projects"] == []
    assert view["finished"][0]["name"] == "shop" and all(b["commit"] for b in view["finished"][0]["boxes"])
    with pytest.raises(FinishLineError, match="not in your list"):
        line.prove(REPO, "People can buy")


def test_the_open_project_cannot_be_added_as_finished(line):
    line.choose(REPO, "People can buy")
    with pytest.raises(FinishLineError, match="not in your list"):
        line.prove(REPO, "People can buy")


def test_a_box_needs_a_commit_that_really_exists(line):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit()]
    line.answers[:] = [_judge([(1, "fffffff"), (2, ""), (2, "abc"), (9, "abc1234"), ("1", "abc1234"), (True, "abc1234")])]
    view = line.check()
    assert view["result"]["ticked"] == [] and view["active"]["progress"] == 0


def test_the_page_checks_by_itself_without_asking_twice(line):
    line._reviewed = datetime.now().astimezone().date()
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit()]
    line.answers[:] = [_judge([(2, "abc1234")])]
    assert line.check(auto=True)["result"]["ticked"] == ["Cart has a total"]
    asked = len(line.asked)
    view = line.check(auto=True)
    assert len(line.asked) == asked and view["result"]["commits"] == 0
    assert view["days"][-1]["commits"] == 1


def test_work_from_before_the_choice_counts_as_days_but_not_ticks(line):
    line._reviewed = datetime.now().astimezone().date()
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit(at=datetime.now(timezone.utc) - timedelta(days=3))]
    asked = len(line.asked)
    view = line.check(auto=True)
    assert view["days"][-4]["commits"] == 1 and view["result"]["commits"] == 0 and len(line.asked) == asked


def test_a_failed_check_is_tried_again(line):
    line._reviewed = datetime.now().astimezone().date()
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit()]
    line.answers[:] = ["no idea"]
    with pytest.raises(FinishLineError):
        line.check(auto=True)
    line.answers[:] = [_judge([(1, "abc1234")])]
    assert line.check(auto=True)["result"]["ticked"] == ["Products show"]


@pytest.mark.parametrize("by", ["teammate", None])  # None: GitHub cannot tell whose email it is
def test_someone_elses_commit_ticks_nothing_and_is_no_day_worked(line, by):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit(by=by)]
    asked = len(line.asked)
    view = line.check()
    assert view["result"]["others"] == 1 and view["result"]["commits"] == 0 and view["active"]["progress"] == 0
    assert view["days"][-1]["commits"] == 0 and len(line.asked) == asked


def test_only_the_owners_commits_are_shown_and_accepted_as_proof(line):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit("bbbbbbb1", "Their cart", by="teammate"), _commit()]
    line.answers[:] = [_judge([(1, "bbbbbbb"), (2, "abc1234")])]
    view = line.check()
    assert view["result"]["ticked"] == ["Cart has a total"] and view["days"][-1]["commits"] == 1
    assert "Their cart" not in line.asked[2][1]


def test_merging_a_teammates_work_is_not_proof(line):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit(parents=2)]
    result = line.check()["result"]
    assert result["commits"] == 0 and result["others"] == 0


def test_a_teammates_earlier_work_does_not_tick_a_box(line):
    line.fake.history = {"src/shop.js": [_commit("aaaaaaa1", "List products", by="teammate"), _commit("ccccccc1", "Sort them")]}
    line.files["Products show"] = ["src/shop.js"]
    line.answers[:] = [_judge([(1, "aaaaaaa"), (2, "ccccccc")])]
    view = line.choose(REPO, "People can buy")
    assert [bool(b["at"]) for b in view["active"]["boxes"]] == [False, True, False]
    assert "List products (by someone else)" in line.asked[1][1]


def _clock(monkeypatch):
    now = [datetime.now(timezone.utc)]
    monkeypatch.setattr("coworker.finishline._now", lambda: now[0])
    return now


def test_a_pause_stops_the_missed_step_timer(line, monkeypatch):
    now = _clock(monkeypatch)
    line.choose(REPO, "People can buy")
    now[0] += timedelta(hours=10)
    view = line.pause("Client's payments are down")
    assert view["paused"]["reason"] == "Client's payments are down"
    now[0] += timedelta(days=5)
    assert not line.overview()["active"]["slipped"]
    view = line.resume()
    assert view["paused"] is None and not view["active"]["slipped"]
    assert view["pauses"][0]["until"] and view["active"]["step"]["title"] == "Add a total"
    now[0] += timedelta(hours=25)
    assert not line.overview()["active"]["slipped"]  # 35 hours of its own
    now[0] += timedelta(hours=2)
    assert line.overview()["active"]["slipped"]
    assert line._habits()[1]["missed_steps"] == 0


def test_a_pause_does_not_hide_a_step_already_missed(line, monkeypatch):
    now = _clock(monkeypatch)
    line.choose(REPO, "People can buy")
    now[0] += timedelta(days=2)
    line.pause("Client's payments are down")
    line.resume()
    assert line._habits()[1]["missed_steps"] == 1


def test_a_pause_needs_a_reason_and_is_not_a_way_to_start_another_project(line):
    with pytest.raises(FinishLineError, match="Pick a project first"):
        line.pause("Client's payments are down")
    line.choose(REPO, "People can buy")
    with pytest.raises(FinishLineError, match="urgent"):
        line.pause("  ")
    with pytest.raises(FinishLineError, match="not paused"):
        line.resume()
    line.pause("Client's payments are down")
    for call in (lambda: line.pause("Again, more"), line.check, line.smaller_step):
        with pytest.raises(FinishLineError, match="paused"):
            call()
    with pytest.raises(FinishLineError, match="Finish shop first"):
        line.choose(REPO, "Something else")
    assert "Client's payments are down" in line._habits()[2]
    view = line.drop("Nobody wanted to buy mangoes online")
    assert view["paused"] is None and view["pauses"] == []


def test_paused_days_do_not_break_the_daily_rule(line, monkeypatch):
    now = _clock(monkeypatch)
    now[0] = datetime(2026, 12, 1, 9, tzinfo=timezone.utc)
    line.choose(REPO, "People can buy")
    line.answers[:] = [_weakness("daily_commit")]
    line.mirror()
    now[0] += timedelta(days=2)  # the 3rd
    line.pause("Client's payments are down")
    now[0] += timedelta(days=1)
    line.resume()
    now[0] += timedelta(days=2)  # the 6th
    assert line.overview()["weakness"]["kept"][:5] == [False, None, None, False, None]


def test_every_box_ticked_leaves_no_step(line):
    line.choose(REPO, "People can buy")
    line.fake.new_commits = [_commit()]
    line.answers[:] = [_judge([(n, "abc1234") for n in (1, 2, 3)], done=True)]
    view = line.check()
    assert view["active"]["progress"] == 100 and view["active"]["step"] is None
    line.answers[:] = ['{"reply": "Well done", "mood": "happy"}']
    assert line.talk("Am I done?")["mood"] == "happy"
    assert line.finish()["finished"][0]["name"] == "shop"


def test_a_project_from_before_checklists_gets_one(line):
    line._reviewed = datetime.now().astimezone().date()
    line.choose(REPO, "People can buy")
    every = json.loads(line._path.read_text())
    for key in ("days", "slips", "weaknesses"):
        del every["real"][key]
    for key in ("boxes", "seen"):
        del every["real"]["active"][key]
    every["real"]["active"]["progress"] = 60
    line._path.write_text(json.dumps(every))
    assert line.overview()["active"]["progress"] == 0
    assert len(line.check(auto=True)["active"]["boxes"]) == 3


def test_an_unreadable_answer_changes_nothing(line):
    line.answers[:] = ["no idea"]
    with pytest.raises(FinishLineError):
        line.choose(REPO, "People can buy")
    assert line.overview()["active"] is None


def test_a_missed_day_is_noticed_and_the_step_shrinks(line, monkeypatch):
    line.choose(REPO, "People can buy")
    later = datetime.now(timezone.utc) + timedelta(days=2)
    monkeypatch.setattr("coworker.finishline._now", lambda: later)
    assert line.overview()["active"]["slipped"]
    view = line.smaller_step()
    assert view["active"]["step"]["minutes"] == 5 and not view["active"]["slipped"]
    numbers = line._habits()[1]
    assert numbers["missed_steps"] == 1 and numbers["smaller_steps"] == 1


def test_dropping_needs_a_reason_and_frees_the_slot(line):
    line.choose(REPO, "People can buy")
    with pytest.raises(FinishLineError):
        line.drop("bored")
    view = line.drop("Nobody wanted to buy mangoes online")
    assert view["active"] is None and view["projects"] == []
    assert view["dropped"][0]["reason"].startswith("Nobody")


def test_sample_projects_run_over_http_and_stay_apart(tmp_path, monkeypatch):
    monkeypatch.setenv("COWORKER_STATE_DIR", str(tmp_path / "state"))
    client = TestClient(create_app(SessionManager(workspace=tmp_path, provider=ScriptedProvider([]))))
    view = client.get("/v1/finish-line").json()
    assert view["sample"] and len(view["projects"]) == 5

    def post(action, **body):
        return client.post(f"/v1/finish-line/{action}", json=body)

    assert post("check").status_code == 409
    chosen = post("choose", repo=view["projects"][0]["repo"], done="A customer can order").json()
    assert chosen["active"]["step"]["title"]
    assert post("check", auto=True).json()["result"]["commits"] == 0
    assert post("pause", reason="Client's site is down").json()["paused"]
    assert post("check").status_code == 409
    assert post("resume").json()["paused"] is None
    assert post("check").json()["result"]["done"] is False
    ticked = post("check").json()
    assert ticked["result"]["done"] is True and ticked["active"]["progress"] == 20
    assert post("finish").json()["finished"][0]["name"] == "duka-website"
    assert post("nonsense").status_code == 404
    assert set(json.loads((tmp_path / "state" / "finish_line.json").read_text())) == {"sample"}


def test_talk_knows_the_facts_and_the_language(line):
    line.choose(REPO, "People can buy")
    line.answers[:] = ['{"reply": "Hapana.", "mood": "stop"}']
    said = [{"from": "me", "text": "Habari"}, "junk"]
    assert line.talk("Nataka kuanza mradi mpya", "sw", said) == {"reply": "Hapana.", "mood": "stop"}
    prompt, facts = line.asked[-1]
    assert "Kiswahili" in prompt and "Them: Habari" in facts and "Open project: shop" in facts
    line.answers[:] = ['{"reply": "Hi", "mood": "furious"}']
    assert line.talk("hello")["mood"] == "calm"
    with pytest.raises(FinishLineError):
        line.talk("  ")


def _weakness(rule="no_polish"):
    return json.dumps({"weakness": "You stop early", "strength": "You start", "improve": "Hide the CSS", "rule": rule, "numbers": 99})


def test_mirror_counts_are_ours_not_the_ais(line, monkeypatch):
    monkeypatch.setattr("coworker.finishline._now", lambda: datetime(2026, 12, 28, 9, tzinfo=timezone.utc))
    line.answers[:] = [_weakness()]
    found = line.mirror()["weakness"]
    assert found["weakness"] == "You stop early" and found["rule"] == "no_polish"
    assert found["numbers"] == {
        "projects": 1, "started_this_year": 1, "stopped_in_a_week": 1, "finished": 0, "missed_steps": 0, "smaller_steps": 0,
    }


def test_the_rule_is_counted_for_a_week_then_reviewed(line, monkeypatch):
    start = datetime(2026, 12, 1, 9, tzinfo=timezone.utc)
    clock = [start]
    monkeypatch.setattr("coworker.finishline._now", lambda: clock[0])
    line.choose(REPO, "People can buy")
    line.answers[:] = [_weakness()]
    assert line.mirror()["weakness"]["kept"] == [None] * 7
    asked = len(line.asked)
    line.mirror()
    assert len(line.asked) == asked  # asking again cannot swap the rule

    def day(n):
        return start + timedelta(days=n)

    line.fake.new_commits = [
        _commit("aaaaaaa0", "New logo colours", day(2)), _commit("bbbbbbb0", "Save orders", day(1)),
        _commit("ccccccc0", "Update theme", day(0)),
    ]
    clock[0] = day(3)
    line.answers[:] = [_judge()]
    view = line.check(auto=True)
    assert view["weakness"]["kept"] == [True, False, None, None, None, None, None]

    clock[0] = day(8)
    line.answers[:] = [_weakness("daily_commit")]
    view = line.check(auto=True)
    assert view["weakness"]["rule"] == "daily_commit" and view["result"]["commits"] == 0
    assert [w["rule"] for w in view["past_weaknesses"]] == ["no_polish"]
    clock[0] = day(10)
    assert line.overview()["weakness"]["kept"][:2] == [False, None]


def test_kiswahili_voice_is_a_real_sound_file():
    from coworker import robot_voice

    wav = robot_voice.speak("Hapana. Tayari una mradi mmoja.")
    if wav is None:
        pytest.skip("no eSpeak NG on this computer")
    assert wav[:4] == b"RIFF" and len(wav) > 20_000


def test_a_grok_key_gives_the_robot_groks_voice(tmp_path, monkeypatch):
    import httpx

    from coworker import robot_voice

    monkeypatch.setenv("COWORKER_STATE_DIR", str(tmp_path / "state"))
    monkeypatch.delenv("XAI_API_KEY", raising=False)
    monkeypatch.setattr(robot_voice, "speak", lambda text: b"RIFF")
    robot_voice.grok_speak.cache_clear()
    sent, status = [], [200]

    def post(url, **kw):
        sent.append((url, kw["headers"]["Authorization"], kw["json"]))
        return httpx.Response(status[0], content=b"mp3")

    monkeypatch.setattr(httpx, "post", post)
    manager = SessionManager(workspace=tmp_path, provider=ScriptedProvider([]))
    client = TestClient(create_app(manager))

    def say(text, lang, **more):
        return client.post("/v1/finish-line/voice", json={"text": text, "lang": lang, **more})

    assert say("Habari", "sw").content == b"RIFF" and say("Hello", "en").status_code == 404 and not sent
    manager.set_provider("xai", {"api_key": "xai-test"})
    answer = say("Habari", "sw")
    assert answer.content == b"mp3" and answer.headers["content-type"] == "audio/mpeg"
    say("Habari", "sw")
    assert sent == [("https://api.x.ai/v1/tts", "Bearer xai-test", {"text": "Habari", "language": "auto", "voice_id": "leo"})]
    say("Hello", "en")
    assert sent[-1][2]["language"] == "en"

    status[0] = 403
    refused = say("Karibu", "sw")
    assert refused.status_code == 502 and "key" in refused.json()["error"] and "xai-test" not in refused.text
    assert say("Karibu", "sw", basic=True).content == b"RIFF"
    status[0] = 200
    assert say("Karibu", "sw").content == b"mp3"  # a failure is not remembered
