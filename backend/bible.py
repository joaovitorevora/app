"""Bible module: Almeida Corrigida Fiel (domínio público) obtida do repositório
thiagobodruk/biblia (GitHub) e cacheada localmente em data/acf.json.
Também contém o gerador dinâmico de perguntas baseado nos metadados reais."""
import json
import random
import re
import unicodedata
from pathlib import Path

import httpx

DATA = Path(__file__).parent / "data" / "acf.json"
SOURCE = "https://raw.githubusercontent.com/thiagobodruk/biblia/master/json/acf.json"
BOOKS: list[dict] = []

CAT_BY_INDEX = [(0, 4, "pentateuco"), (5, 16, "historia"), (17, 21, "poeticos"),
                (22, 38, "profetas"), (39, 43, "evangelhos"), (44, 65, "cartas")]


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower().strip()


async def load():
    global BOOKS
    if not DATA.exists():
        DATA.parent.mkdir(exist_ok=True)
        async with httpx.AsyncClient(timeout=60, follow_redirects=True) as c:
            r = await c.get(SOURCE)
            DATA.write_bytes(r.content)
    BOOKS = json.loads(DATA.read_text(encoding="utf-8-sig"))


def category_of(idx: int) -> str:
    for a, b, c in CAT_BY_INDEX:
        if a <= idx <= b:
            return c
    return "cartas"


def find_book(name: str):
    n = norm(name)
    for i, b in enumerate(BOOKS):
        bn = norm(b["name"])
        if bn == n or bn.startswith(n + " ") or n == norm(b["abbrev"]):
            return i, b
    return None, None


def chapter(ref: str):
    m = re.match(r"^\s*(.+?)\s+(\d+)(?::(\d+))?", ref)
    if not m:
        return None
    idx, book = find_book(m.group(1))
    if book is None:
        return None
    ch = int(m.group(2))
    if ch < 1 or ch > len(book["chapters"]):
        return None
    verses = book["chapters"][ch - 1]
    return {
        "book": book["name"], "chapter": ch, "highlight": int(m.group(3)) if m.group(3) else None,
        "testament": "Antigo Testamento" if idx < 39 else "Novo Testamento",
        "verses": [{"n": i + 1, "text": t} for i, t in enumerate(verses)],
        "translation": "Almeida Corrigida Fiel",
    }


def verse_text(ref: str) -> str | None:
    c = chapter(ref)
    if not c or not c["highlight"]:
        return None
    v = c["highlight"]
    return c["verses"][v - 1]["text"] if v <= len(c["verses"]) else None


def dynamic_question(cat_names: dict) -> dict:
    """Gera pergunta a partir dos metadados reais dos livros bíblicos."""
    idx = random.randrange(len(BOOKS))
    book = BOOKS[idx]
    name = book["name"]
    kind = random.choice(["testamento", "categoria", "capitulos", "seguinte"])
    if kind == "seguinte" and idx == len(BOOKS) - 1:
        kind = "testamento"
    if kind == "testamento":
        text, correct = f"O livro de {name} está no Antigo ou no Novo Testamento?", (
            "Antigo Testamento" if idx < 39 else "Novo Testamento")
        wrong = ["Novo Testamento" if idx < 39 else "Antigo Testamento", "Livros apócrifos", "Nenhum dos dois"]
    elif kind == "categoria":
        cat = category_of(idx)
        text, correct = f"Em qual grupo de livros fica {name}?", cat_names[cat]
        wrong = random.sample([v for k, v in cat_names.items() if k != cat], 3)
    elif kind == "capitulos":
        total = len(book["chapters"])
        text, correct = f"Quantos capítulos tem o livro de {name}?", str(total)
        pool = {total + d for d in (-3, -2, -1, 1, 2, 4, 6) if total + d > 0} - {total}
        wrong = [str(x) for x in random.sample(sorted(pool), 3)]
    else:
        nxt = BOOKS[idx + 1]["name"]
        text, correct = f"Qual livro vem logo depois de {name} na Bíblia?", nxt
        others = [b["name"] for b in BOOKS if b["name"] not in (nxt, name)]
        wrong = random.sample(others, 3)
    return {"id": f"dyn-{idx}-{kind}", "category": category_of(idx), "text": text,
            "correct": correct, "wrong": wrong, "ref": f"{name} 1:1",
            "explanation": f"{name} é o livro nº {idx + 1} da Bíblia, com {len(book['chapters'])} capítulos.",
            "dynamic": True}


def stage_ranges(bi: int) -> list[tuple[int, int]]:
    ch = len(BOOKS[bi]["chapters"])
    n = max(3, min(12, -(-ch // 4)))
    out = []
    for s in range(n):
        a = min(ch, s * ch // n + 1)
        out.append((a, max(a, (s + 1) * ch // n)))
    return out


def _words(t: str) -> list[str]:
    return t.split()


def gen_book_question(bi: int, ch_from: int, ch_to: int, rng=random, kind: str | None = None) -> dict | None:
    """Gera pergunta real a partir do texto bíblico (Almeida) de um livro/capítulos."""
    book = BOOKS[bi]
    name = book["name"]
    chapters = book["chapters"]
    for _ in range(12):
        ch = rng.randint(ch_from, ch_to)
        verses = chapters[ch - 1]
        v = rng.randrange(len(verses))
        words = _words(verses[v])
        if 8 <= len(words) <= 30:
            break
    else:
        return None
    k = kind or rng.choice(["complete", "complete", "capitulo"])
    if k == "capitulo" and len(chapters) < 4:
        k = "livro"
    ref = f"{name} {ch}:{v + 1}"
    base = {"category": category_of(bi), "ref": ref, "book": bi, "chapter": ch, "generated": True}
    if k == "complete":
        n = min(5, max(3, len(words) // 3))
        prefix = words[:-n]
        if len(prefix) > 16:
            prefix = ["..."] + prefix[-16:]
        correct = " ".join(words[-n:])
        wrong = set()
        for _ in range(40):
            c2 = chapters[rng.randrange(len(chapters))]
            w2 = _words(c2[rng.randrange(len(c2))])
            if len(w2) >= n + 3:
                cand = " ".join(w2[-n:])
                if cand != correct:
                    wrong.add(cand)
            if len(wrong) == 3:
                break
        if len(wrong) < 3:
            return None
        return {**base, "id": f"g{bi}-{ch}-{v + 1}-c", "text": f"Complete o versículo ({name}): “{' '.join(prefix)} ...”",
                "correct": correct, "wrong": list(wrong),
                "explanation": f"Versículo completo: “{verses[v]}”"}
    quote = " ".join(words[:18]) + ("..." if len(words) > 18 else "")
    if k == "capitulo":
        others = rng.sample([c for c in range(1, len(chapters) + 1) if c != ch], 3)
        return {**base, "id": f"g{bi}-{ch}-{v + 1}-k", "text": f"Em qual capítulo de {name} está escrito: “{quote}”?",
                "correct": f"Capítulo {ch}", "wrong": [f"Capítulo {c}" for c in others],
                "explanation": f"Esse texto está em {ref}, no contexto do capítulo {ch}."}
    near = [i for i in range(max(0, bi - 6), min(len(BOOKS), bi + 7)) if i != bi]
    others = rng.sample(near, 3)
    return {**base, "id": f"g{bi}-{ch}-{v + 1}-l", "text": f"Em qual livro está escrito: “{quote}”?",
            "correct": name, "wrong": [BOOKS[i]["name"] for i in others],
            "explanation": f"Esse texto está em {ref}."}
