"""Motor de duelo 1v1 em tempo real via WebSocket."""
import asyncio
import logging
import random
import string
import time
import uuid
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import WebSocket, WebSocketDisconnect

log = logging.getLogger("duel")
ROUNDS, ROUND_SECONDS, GRACE, QUEUE_WAIT = 7, 15, 15, 10
ROOM_TTL, ROOM_CLEANUP_INTERVAL = 10 * 60, 60
BOT_NAME = "Discípulo Virtual"
EMOTES = ["Boa!", "Amém!", "Essa foi difícil!", "Glória!"]
G: dict = {}
queue: list[dict] = []          # {uid, info, ws, t}
rooms: dict[str, dict] = {}     # code -> {uid, info, ws}
matches: dict[str, "Match"] = {}
user_match: dict[str, str] = {}
matchmaking_lock = asyncio.Lock()
pending_users: set[str] = set()


def setup(db, questions, pick, apply_results, public_user, user_from_token, is_vip):
    G.update(db=db, Q=questions, pick=pick, apply=apply_results, pub=public_user, tok=user_from_token, vip=is_vip)


async def send(ws, msg):
    if ws is None:
        return
    try:
        await ws.send_json(msg)
    except Exception:
        pass


class Player:
    def __init__(self, uid, info, ws=None, bot=False):
        self.uid, self.info, self.ws, self.bot = uid, info, ws, bot
        self.score, self.streak, self.answer, self.disc_at, self.results = 0, 0, None, None, []
        self.rematch = False

    def public(self):
        return {"id": self.uid, "username": self.info["username"], "avatar": self.info["avatar"],
                "level": self.info["level"], "bot": self.bot}


class Match:
    def __init__(self, a: Player, b: Player, private=False, questions=None):
        self.id = uuid.uuid4().hex[:12]
        self.p = [a, b]
        self.private = private
        self.questions = questions
        self.round, self.deadline, self.ended, self.sudden = 0, 0, False, False
        self.forfeit_by = None
        matches[self.id] = self
        for pl in self.p:
            if not pl.bot:
                user_match[pl.uid] = self.id

    def other(self, pl):
        return self.p[1] if pl is self.p[0] else self.p[0]

    def player(self, uid):
        return next((x for x in self.p if x.uid == uid), None)

    async def broadcast(self, fn):
        for pl in self.p:
            await send(pl.ws, fn(pl))

    def scores(self):
        return {pl.uid: pl.score for pl in self.p}

    def check_forfeit(self):
        for pl in self.p:
            if not pl.bot and pl.ws is None and pl.disc_at and time.time() - pl.disc_at > GRACE:
                self.forfeit_by = pl.uid
                return True
        return False

    def state(self, pl):
        return {"type": "matched", "match_id": self.id, "you": pl.public(), "opponent": self.other(pl).public(),
                "rounds": ROUNDS, "scores": self.scores(), "private": self.private}

    async def run(self):
        try:
            await self.broadcast(self.state)
            await asyncio.sleep(3)
            qi = 0
            while not self.ended:
                self.round += 1
                if self.round > ROUNDS:
                    a, b = self.p
                    if a.score != b.score or self.round > ROUNDS + 3:
                        break
                    self.sudden = True
                await self.play_round(self.questions[qi])
                qi += 1
                if self.forfeit_by:
                    break
                if self.sudden:
                    a, b = self.p
                    ra, rb = a.results[-1]["points"], b.results[-1]["points"]
                    if ra != rb:
                        a.score += 1 if ra > rb else 0
                        b.score += 1 if rb > ra else 0
                        break
            await self.finish()
        except Exception as e:  # pragma: no cover
            log.exception("match error %s", e)
        finally:
            self.ended = True

    async def play_round(self, q):
        for pl in self.p:
            pl.answer = None
        self.deadline = time.time() + ROUND_SECONDS
        pub_q = {k: q[k] for k in ("id", "category", "text", "options", "ref")}
        await self.broadcast(lambda pl: {"type": "round_start", "round": self.round, "total": ROUNDS,
                                         "sudden_death": self.sudden, "question": pub_q,
                                         "duration": ROUND_SECONDS, "scores": self.scores()})
        bot_task = None
        for pl in self.p:
            if pl.bot:
                bot_task = asyncio.create_task(self.bot_answer(pl, q))
        while time.time() < self.deadline and not all(pl.answer is not None for pl in self.p):
            if self.check_forfeit():
                break
            await asyncio.sleep(0.2)
        if bot_task:
            bot_task.cancel()
        res = {}
        for pl in self.p:
            choice, left = pl.answer if pl.answer else (None, 0)
            ok = choice == q["correct_index"]
            pts = int(500 + 500 * left / ROUND_SECONDS) if ok else 0
            if not self.sudden:
                pl.score += pts
            pl.streak = pl.streak + 1 if ok else 0
            r = {"qid": q["id"], "correct": ok, "choice": choice, "points": pts, "time_left": left,
                 "category": q["category"]}
            pl.results.append(r)
            res[pl.uid] = r
        await self.broadcast(lambda pl: {"type": "round_result", "round": self.round, "correct_index": q["correct_index"],
                                         "answers": res, "scores": self.scores(), "ref": q["ref"],
                                         "explanation": q["explanation"],
                                         "streaks": {x.uid: x.streak for x in self.p}})
        for pl in self.p:
            if pl.bot and random.random() < 0.25:
                await self.emote(pl, random.choice(EMOTES))
        await asyncio.sleep(4)

    async def bot_answer(self, pl, q):
        await asyncio.sleep(random.uniform(3, 11))
        acc = min(0.85, 0.55 + pl.info["level"] * 0.02)
        choice = q["correct_index"] if random.random() < acc else random.choice(
            [i for i in range(4) if i != q["correct_index"]])
        await self.submit(pl, choice)

    async def submit(self, pl, choice):
        if pl.answer is not None or time.time() > self.deadline:
            return
        pl.answer = (choice, max(0.0, self.deadline - time.time()))
        await send(self.other(pl).ws, {"type": "opponent_status", "status": "answered"})
        await send(pl.ws, {"type": "answer_ack", "round": self.round})

    async def emote(self, pl, text):
        if text in EMOTES:
            await self.broadcast(lambda x: {"type": "emote", "from": pl.uid, "text": text})

    async def finish(self):
        self.ended = True
        a, b = self.p
        if self.forfeit_by:
            winner = self.other(self.player(self.forfeit_by)).uid
        else:
            winner = a.uid if a.score > b.score else b.uid if b.score > a.score else None
        review = []
        for i, (ra, rb) in enumerate(zip(a.results, b.results)):
            q = next(x for x in self.questions if x["id"] == ra["qid"])
            review.append({"round": i + 1, "text": q["text"], "answer": q["options"][q["correct_index"]],
                           "ref": q["ref"], "explanation": q["explanation"], "category": q["category"],
                           "results": {a.uid: ra, b.uid: rb}})
        rewards = {}
        db = G["db"]
        for pl in self.p:
            if pl.bot:
                continue
            won, draw = winner == pl.uid, winner is None
            xp, coins = (60, 30) if won else (30, 15) if draw else (20, 10)
            u = await db.users.find_one({"_id": ObjectId(pl.uid)})
            if not u:
                continue
            if G["vip"](u):
                xp, coins = xp * 2, coins * 2
            inc_field = "duel_wins" if won else "duel_draws" if draw else "duel_losses"
            ws_ = u["duel_win_streak"] + 1 if won else 0
            await db.users.update_one({"_id": u["_id"]}, {"$inc": {inc_field: 1}, "$set": {
                "duel_win_streak": ws_, "duel_best_streak": max(u["duel_best_streak"], ws_)}})
            u = await db.users.find_one({"_id": u["_id"]})
            res = [r for r in pl.results if not r["qid"].startswith("dyn")]
            out = await G["apply"](u, res, xp, coins)
            rewards[pl.uid] = {"xp": xp, "coins": coins, "new_achievements": out["new_achievements"]}
            await db.duel_participants.insert_one({"match_id": self.id, "user_id": pl.uid, "score": pl.score,
                                                   "won": won, "created_at": datetime.now(timezone.utc).isoformat()})
        await db.duel_rooms.insert_one({"match_id": self.id, "private": self.private, "winner": winner,
                                        "players": [x.public() for x in self.p], "scores": self.scores(),
                                        "forfeit_by": self.forfeit_by,
                                        "created_at": datetime.now(timezone.utc).isoformat()})
        await self.broadcast(lambda pl: {"type": "match_end", "winner": winner, "scores": self.scores(),
                                         "forfeit_by": self.forfeit_by, "review": review,
                                         "rewards": rewards.get(pl.uid, {"xp": 0, "coins": 0, "new_achievements": []})})
        await asyncio.sleep(60)  # janela para revanche
        for pl in self.p:
            if user_match.get(pl.uid) == self.id:
                user_match.pop(pl.uid, None)
        matches.pop(self.id, None)


def bot_player(level):
    lvl = max(1, level + random.randint(-2, 2))
    return Player(f"bot-{uuid.uuid4().hex[:6]}", {"username": BOT_NAME, "level": lvl,
                                                  "avatar": random.choice(["dove", "lamb", "book", "star"])}, bot=True)


async def start(a: Player, b: Player, private=False):
    qs = await G["pick"]([p.uid for p in (a, b) if not p.bot], ROUNDS + 3)
    m = Match(a, b, private, qs)
    asyncio.create_task(m.run())
    return m


def user_is_busy(uid: str) -> bool:
    return (uid in pending_users or uid in user_match
            or any(entry["uid"] == uid for entry in queue)
            or any(room["uid"] == uid for room in rooms.values()))


async def start_reserved(a: Player, b: Player, private=False):
    try:
        return await start(a, b, private)
    finally:
        async with matchmaking_lock:
            pending_users.discard(a.uid)
            pending_users.discard(b.uid)


async def bot_fallback(entry):
    await asyncio.sleep(QUEUE_WAIT)
    async with matchmaking_lock:
        if entry not in queue:
            return
        queue.remove(entry)
        pending_users.add(entry["uid"])
    await start_reserved(Player(entry["uid"], entry["info"], entry["ws"]), bot_player(entry["info"]["level"]))


async def dequeue(uid):
    async with matchmaking_lock:
        _dequeue_locked(uid)


def _dequeue_locked(uid):
    for e in [e for e in queue if e["uid"] == uid]:
        queue.remove(e)
    for c in [c for c, r in rooms.items() if r["uid"] == uid]:
        rooms.pop(c, None)


async def cleanup_rooms():
    while True:
        await asyncio.sleep(ROOM_CLEANUP_INTERVAL)
        cutoff = time.time() - ROOM_TTL
        expired = []
        async with matchmaking_lock:
            for code, room in list(rooms.items()):
                if room.get("created_at", time.time()) <= cutoff:
                    expired.append(rooms.pop(code))
        for room in expired:
            await send(room["ws"], {"type": "error", "message": "A sala privada expirou."})


async def handle(ws: WebSocket, token: str):
    uid = G["tok"](token)
    await ws.accept()
    u = await G["db"].users.find_one({"_id": ObjectId(uid)}) if uid and ObjectId.is_valid(uid) else None
    if not u:
        await send(ws, {"type": "error", "message": "Sessão inválida."})
        await ws.close()
        return
    info = {"username": u["username"], "avatar": u["avatar"], "level": 1 + u["xp"] // 200}
    await send(ws, {"type": "hello"})
    try:
        while True:
            msg = await ws.receive_json()
            t = msg.get("type")
            m = matches.get(user_match.get(uid, ""))
            if t == "resume":
                if m and not m.ended:
                    pl = m.player(uid)
                    pl.ws, pl.disc_at = ws, None
                    await send(ws, {**m.state(pl), "resumed": True, "round": m.round})
                    await send(m.other(pl).ws, {"type": "opponent_reconnected"})
                else:
                    await send(ws, {"type": "no_match"})
            elif t == "quick":
                rival, entry, busy = None, None, False
                async with matchmaking_lock:
                    if user_is_busy(uid):
                        busy = True
                    else:
                        rival = next((e for e in queue if abs(e["info"]["level"] - info["level"]) <= 10), None)
                        if rival:
                            queue.remove(rival)
                            pending_users.update((rival["uid"], uid))
                        else:
                            entry = {"uid": uid, "info": info, "ws": ws, "t": time.time()}
                            queue.append(entry)
                if busy:
                    await send(ws, {"type": "error", "message": "Você já está em uma fila, sala ou partida ativa."})
                elif rival:
                    await start_reserved(Player(rival["uid"], rival["info"], rival["ws"]), Player(uid, info, ws))
                else:
                    asyncio.create_task(bot_fallback(entry))
                    await send(ws, {"type": "queued", "wait": QUEUE_WAIT})
            elif t == "create_room":
                async with matchmaking_lock:
                    if user_is_busy(uid):
                        code = None
                    else:
                        code = "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
                        while code in rooms:
                            code = "".join(random.choices(string.ascii_uppercase + string.digits, k=6))
                        rooms[code] = {"uid": uid, "info": info, "ws": ws, "created_at": time.time()}
                if code:
                    await send(ws, {"type": "room_created", "code": code})
                else:
                    await send(ws, {"type": "error", "message": "Você já está em uma fila, sala ou partida ativa."})
            elif t == "join_room":
                code = str(msg.get("code", "")).upper().strip()
                busy = False
                async with matchmaking_lock:
                    if user_is_busy(uid):
                        busy, r = True, None
                    else:
                        r = rooms.get(code)
                        if r and time.time() - r.get("created_at", time.time()) >= ROOM_TTL:
                            rooms.pop(code, None)
                            r = None
                        if r and r["uid"] != uid:
                            rooms.pop(code)
                            pending_users.update((r["uid"], uid))
                        else:
                            r = None
                if busy:
                    await send(ws, {"type": "error", "message": "Você já está em uma fila, sala ou partida ativa."})
                elif not r:
                    await send(ws, {"type": "error", "message": "Sala não encontrada. Confira o código."})
                else:
                    await start_reserved(Player(r["uid"], r["info"], r["ws"]), Player(uid, info, ws), private=True)
            elif t == "cancel":
                await dequeue(uid)
                await send(ws, {"type": "cancelled"})
            elif m and t == "answer":
                if msg.get("round") == m.round:
                    await m.submit(m.player(uid), int(msg.get("choice", -1)))
            elif m and t == "emote":
                await m.emote(m.player(uid), msg.get("text"))
            elif m and t == "rematch" and m.ended:
                pl, op = m.player(uid), m.other(m.player(uid))
                pl.rematch = True
                if op.bot or op.rematch:
                    async with matchmaking_lock:
                        for x in m.p:
                            user_match.pop(x.uid, None)
                            if not x.bot:
                                pending_users.add(x.uid)
                    nb = bot_player(info["level"]) if op.bot else Player(op.uid, op.info, op.ws)
                    await start_reserved(Player(uid, info, ws), nb, m.private)
                else:
                    await send(op.ws, {"type": "rematch_requested"})
    except (WebSocketDisconnect, RuntimeError):
        pass
    except Exception as e:
        log.warning("ws error %s", e)
    finally:
        await dequeue(uid)
        m = matches.get(user_match.get(uid, ""))
        if m and not m.ended:
            pl = m.player(uid)
            if pl.ws is ws:
                pl.ws, pl.disc_at = None, time.time()
                await send(m.other(pl).ws, {"type": "opponent_disconnected", "grace": GRACE})
