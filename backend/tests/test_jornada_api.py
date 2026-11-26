# Jornada Bíblica backend regression tests (auth, stages, game, roleta, powerups, hearts, bible, leaderboard, duel WS)
import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import os
import time
import uuid

import pytest
import requests
import websockets

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")
WS_URL = BASE_URL.replace("https://", "wss://").replace("http://", "ws://") + "/api/ws/duel"
EMAIL, PW = "teste@jornada.com", "teste123"


def H(t):
    return {"Authorization": f"Bearer {t}"}


@pytest.fixture(scope="module")
def guest():
    r = requests.post(f"{BASE_URL}/api/auth/guest")
    assert r.status_code == 200
    return r.json()


@pytest.fixture(scope="module")
def reg_user():
    email = f"test_{uuid.uuid4().hex[:8]}@jornada.com"
    r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": email, "password": "senha123", "username": "TEST_user"})
    assert r.status_code == 200, r.text
    d = r.json()
    d["email"] = email
    return d


# ---- Auth ----
class TestAuth:
    def test_login_seed(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": PW})
        assert r.status_code == 200
        assert r.json()["user"]["email"] == EMAIL and r.json()["token"]

    def test_login_wrong(self):
        r = requests.post(f"{BASE_URL}/api/auth/login", json={"email": EMAIL, "password": "errada"})
        assert r.status_code == 401

    def test_register_dup(self, reg_user):
        assert reg_user["user"]["guest"] is False and reg_user["user"]["hearts"] == 5
        r = requests.post(f"{BASE_URL}/api/auth/register", json={"email": reg_user["email"], "password": "senha123", "username": "X1"})
        assert r.status_code == 409

    def test_me_unauth(self):
        assert requests.get(f"{BASE_URL}/api/me").status_code in (401, 403)

    def test_update_me(self, reg_user):
        r = requests.put(f"{BASE_URL}/api/me", json={"username": "TEST_novo", "avatar": "lion"}, headers=H(reg_user["token"]))
        assert r.status_code == 200
        me = requests.get(f"{BASE_URL}/api/me", headers=H(reg_user["token"])).json()
        assert me["username"] == "TEST_novo" and me["avatar"] == "lion"

    def test_forgot_reset(self, reg_user):
        r = requests.post(f"{BASE_URL}/api/auth/forgot-password", json={"email": reg_user["email"]})
        assert r.status_code == 200
        assert r.json() == {"message": "Se o e-mail estiver cadastrado, enviaremos as instruções."}
        assert "dev_code" not in r.json()

    def test_forgot_unknown(self):
        r = requests.post(f"{BASE_URL}/api/auth/forgot-password", json={"email": "nope_x@jornada.com"})
        assert r.status_code == 200
        assert r.json() == {"message": "Se o e-mail estiver cadastrado, enviaremos as instruções."}
        assert "dev_code" not in r.json()

    def test_guest_link(self):
        g = requests.post(f"{BASE_URL}/api/auth/guest").json()
        assert g["user"]["guest"] is True
        email = f"test_link_{uuid.uuid4().hex[:6]}@jornada.com"
        r = requests.post(f"{BASE_URL}/api/auth/link", json={"email": email, "password": "senha123"}, headers=H(g["token"]))
        assert r.status_code == 200 and r.json()["user"]["guest"] is False
        assert requests.post(f"{BASE_URL}/api/auth/link", json={"email": email + "x", "password": "senha123"}, headers=H(g["token"])).status_code == 409


# ---- Stages / game sessions ----
def answer_game(token, game, known_answers=None):
    answers, correct_answers = [], {}
    for question in game["questions"]:
        selected = (question["options"].index(known_answers[question["id"]])
                    if known_answers else 0)
        response = requests.post(f"{BASE_URL}/api/game/answer", json={
            "session_id": game["session_id"], "question_id": question["id"],
            "selected_index": selected, "time_taken": 0,
        }, headers=H(token))
        assert response.status_code == 200, response.text
        result = response.json()
        answers.append({"question_id": question["id"], "selected_index": result["selected_index"],
                        "time_taken": result["time_taken"]})
        correct_answers[question["id"]] = question["options"][result["correct_index"]]
    return answers, correct_answers


def start_game(token, mode, **context):
    response = requests.post(f"{BASE_URL}/api/game/start", json={"mode": mode, **context}, headers=H(token))
    assert response.status_code == 200, response.text
    return response.json()


def finish_game(token, game, answers):
    return requests.post(f"{BASE_URL}/api/game/finish", json={
        "session_id": game["session_id"], "answers": answers,
    }, headers=H(token))


class TestGame:
    def test_books_and_locked_stage(self, guest):
        token = guest["token"]
        books = requests.get(f"{BASE_URL}/api/books", headers=H(token)).json()
        assert len(books) == 66 and books[0]["unlocked"]
        detail = requests.get(f"{BASE_URL}/api/books/0", headers=H(token)).json()
        assert detail["stages"] and detail["stages"][0]["unlocked"] and not detail["stages"][1]["unlocked"]
        response = requests.post(f"{BASE_URL}/api/game/start", json={
            "mode": "stage", "book": 0, "stage": 1,
        }, headers=H(token))
        assert response.status_code == 403

    def test_stage_session_answer_and_finish(self, guest):
        token = guest["token"]
        game = start_game(token, "stage", book=0, stage=0)
        assert len(game["questions"]) == 6
        assert all("correct_index" not in q and "explanation" not in q for q in game["questions"])
        answers, _ = answer_game(token, game)
        response = finish_game(token, game, answers)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == len(game["questions"])
        assert requests.get(f"{BASE_URL}/api/me", headers=H(token)).json()["hearts"] == 4
        assert finish_game(token, game, answers).status_code == 404

    def test_hearts_zero_402_and_refill(self):
        g = requests.post(f"{BASE_URL}/api/auth/guest").json()
        t = g["token"]
        for _ in range(5):
            assert requests.post(f"{BASE_URL}/api/game/start", json={
                "mode": "stage", "book": 0, "stage": 0,
            }, headers=H(t)).status_code == 200
        me = requests.get(f"{BASE_URL}/api/me", headers=H(t)).json()
        assert me["hearts"] == 0 and me["next_heart_in"] is not None
        assert requests.post(f"{BASE_URL}/api/game/start", json={
            "mode": "stage", "book": 0, "stage": 0,
        }, headers=H(t)).status_code == 402
        r = requests.post(f"{BASE_URL}/api/hearts/refill", headers=H(t))
        assert r.status_code == 200 and r.json()["hearts"] == 5 and r.json()["verse_refill_available"] is False
        assert requests.post(f"{BASE_URL}/api/hearts/refill", headers=H(t)).status_code == 409

    def test_daily_reward_claim_is_atomic(self):
        token = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
        seed_game = start_game(token, "daily")
        _, known_answers = answer_game(token, seed_game)
        games = [start_game(token, "daily") for _ in range(3)]
        payloads = [(game, answer_game(token, game, known_answers)[0]) for game in games]
        with ThreadPoolExecutor(max_workers=len(payloads)) as executor:
            responses = list(executor.map(lambda pair: finish_game(token, pair[0], pair[1]), payloads))
        assert all(response.status_code == 200 for response in responses), [r.text for r in responses]
        earned_xp = [response.json()["xp_earned"] for response in responses]
        assert sum(value > 0 for value in earned_xp) == 1
        assert sum(earned_xp) > 0
        assert all(response.json()["coins_earned"] == 0 for response in responses if response.json()["xp_earned"] == 0)


# ---- Roleta / powerups ----
class TestRoletaPowerup:
    def test_roleta_ticket_and_session_finish(self):
        token = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
        ticket = None
        for _ in range(10):
            ticket = requests.post(f"{BASE_URL}/api/roleta/spin", headers=H(token)).json()
            if ticket["segment"] != "coroa":
                break
        assert ticket and ticket["segment"] != "coroa"
        game = start_game(token, "roleta", category=ticket["segment"], spin_id=ticket["spin_id"])
        assert len(game["questions"]) == 1
        assert "correct_index" not in game["questions"][0]
        answers, _ = answer_game(token, game)
        assert finish_game(token, game, answers).status_code == 200

    def test_powerups(self):
        token = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
        game = start_game(token, "stage", book=0, stage=0)
        question_id = game["questions"][0]["id"]
        coins = requests.get(f"{BASE_URL}/api/me", headers=H(token)).json()["coins"]
        r = requests.post(f"{BASE_URL}/api/powerup", json={
            "type": "fifty", "session_id": game["session_id"], "question_id": question_id,
        }, headers=H(token))
        assert r.status_code == 200 and r.json()["coins"] == coins - 20
        assert len(r.json()["hidden_options"]) == 2
        while True:
            r = requests.post(f"{BASE_URL}/api/powerup", json={
                "type": "time", "session_id": game["session_id"], "question_id": question_id,
            }, headers=H(token))
            if r.status_code != 200:
                break
        assert r.status_code == 402
        assert requests.get(f"{BASE_URL}/api/me", headers=H(token)).json()["coins"] < 10


# ---- Bible / misc ----
class TestMisc:
    def test_verse_of_day(self):
        d = requests.get(f"{BASE_URL}/api/verse-of-day").json()
        assert d["ref"] and d["text"]

    def test_chapter(self):
        r = requests.get(f"{BASE_URL}/api/bible/chapter", params={"ref": "João 3:16"})
        assert r.status_code == 200, r.text
        print(json.dumps(r.json(), ensure_ascii=False)[:300])
        assert requests.get(f"{BASE_URL}/api/bible/chapter", params={"ref": "Xyz 99:1"}).status_code == 404

    def test_dynamic(self):
        d = requests.get(f"{BASE_URL}/api/questions/dynamic", params={"n": 3}).json()
        assert len(d) == 3 and all(len(q["options"]) == 4 for q in d)
        assert all("correct_index" not in q and "explanation" not in q for q in d)

    @pytest.mark.parametrize("typ", ["weekly", "global", "duels"])
    def test_leaderboard(self, guest, typ):
        d = requests.get(f"{BASE_URL}/api/leaderboard", params={"type": typ}, headers=H(guest["token"])).json()
        assert len(d["rows"]) > 0 and d["rows"][0]["position"] == 1
        vals = [r["value"] for r in d["rows"]]
        assert vals == sorted(vals, reverse=True)


# ---- Duel WebSocket ----
async def _recv_until(ws, typ, timeout):
    end = time.time() + timeout
    while time.time() < end:
        m = json.loads(await asyncio.wait_for(ws.recv(), timeout=end - time.time()))
        if m["type"] == typ:
            return m
    raise TimeoutError(typ)


async def _private_duel():
    a = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
    b = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
    async with websockets.connect(f"{WS_URL}?token={a}") as wa, websockets.connect(f"{WS_URL}?token={b}") as wb:
        await _recv_until(wa, "hello", 10); await _recv_until(wb, "hello", 10)
        await wa.send(json.dumps({"type": "create_room"}))
        code = (await _recv_until(wa, "room_created", 10))["code"]
        assert len(code) == 6
        await wb.send(json.dumps({"type": "join_room", "code": code.lower()}))
        await _recv_until(wa, "matched", 10); await _recv_until(wb, "matched", 10)
        rounds = 0
        while True:
            m = json.loads(await asyncio.wait_for(wa.recv(), 30))
            if m["type"] == "round_start":
                rounds += 1
                await wa.send(json.dumps({"type": "answer", "round": m["round"], "choice": 0}))
                await wb.send(json.dumps({"type": "answer", "round": m["round"], "choice": 1}))
            if m["type"] == "match_end":
                return rounds, m


async def _disconnect_forfeit():
    a = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
    b = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
    wa = await websockets.connect(f"{WS_URL}?token={a}")
    wb = await websockets.connect(f"{WS_URL}?token={b}")
    await _recv_until(wa, "hello", 10); await _recv_until(wb, "hello", 10)
    await wa.send(json.dumps({"type": "create_room"}))
    code = (await _recv_until(wa, "room_created", 10))["code"]
    await wb.send(json.dumps({"type": "join_room", "code": code}))
    await _recv_until(wa, "round_start", 15)
    await wb.close()
    await _recv_until(wa, "opponent_disconnected", 10)
    end = await _recv_until(wa, "match_end", 60)
    await wa.close()
    return end


async def _quick_bot():
    t = requests.post(f"{BASE_URL}/api/auth/guest").json()["token"]
    async with websockets.connect(f"{WS_URL}?token={t}") as w:
        await _recv_until(w, "hello", 10)
        t0 = time.time()
        await w.send(json.dumps({"type": "quick"}))
        m = await _recv_until(w, "matched", 25)
        return time.time() - t0, m


class TestDuelWS:
    def test_invalid_token(self):
        async def go():
            async with websockets.connect(f"{WS_URL}?token=bad") as w:
                return json.loads(await asyncio.wait_for(w.recv(), 10))
        assert asyncio.run(go())["type"] == "error"

    def test_quick_bot(self):
        dt, m = asyncio.run(_quick_bot())
        print("OPP", m["opponent"], dt)
        assert m["opponent"]["bot"] is True and m["opponent"]["username"] == "Discípulo Virtual"
        assert 8 <= dt <= 20

    def test_private_full_duel(self):
        rounds, end = asyncio.run(_private_duel())
        assert rounds >= 7 and len(end["review"]) >= 7
        assert end["rewards"]["xp"] in (20, 30, 60)

    def test_disconnect_forfeit(self):
        end = asyncio.run(_disconnect_forfeit())
        assert end["forfeit_by"] is not None and end["winner"] != end["forfeit_by"]
