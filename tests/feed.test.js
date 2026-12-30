import assert from "node:assert";
import { test } from "vitest";
import { createTracker, parsePairHtml, parsePaste, parseRow, parseSets, withPasted } from "../src/feed.js";

function harness(saved) {
  const calls = [];
  const record = (name) => (...args) => calls.push([name, ...args]);
  const timers = [];
  const screen = {
    courts: 5,
    isOurs: (p) => p.i.endsWith("CSJBAD57"),
    setHeader: record("header"), setCourt: record("court"), setScore: record("score"),
    endMatch: record("end"), setQueue: record("queue"),
  };
  const sent = [];
  const tracker = createTracker(screen, { saved, eventId: "7", send: (e) => sent.push(e), setTimer: (fn) => timers.push(fn) });
  return { calls, tracker, sent, timers, of: (name) => calls.filter((c) => c[0] === name) };
}

const player = (familyname, firstname, team) => ({ familyname, firstname, team, member: { catage: { nameshort: "Sénior" } } });
const match = (over = {}) => ({
  eventid: 7, eventname: "Tournoi", number: 10, baseid: 0, court: 2, label: "DH S01", round: "Poule A",
  pair1: { id: 1, player1: player("MARTIN", "Léa", "Club A") },
  pair2: { id: 2, player1: player("DUPONT", "Paul", "Club B") }, ...over,
});

test("parses set scores", () => {
  assert.deepStrictEqual(parseSets("13-15 15-13 0-0"), [[13, 15], [15, 13], [0, 0]]);
  assert.deepStrictEqual(parseSets(""), []);
});

test("parses pair html and organiser rows", () => {
  assert.deepStrictEqual(parsePairHtml("<p>MARTIN Léa<span>Sen - N2 - OFPBAD54</span></p>"), [{ n: "MARTIN Léa", i: "Sen - N2 - OFPBAD54" }]);
  const row = parseRow(`<div class="line-match match-warm"><span class="live-terrain">0</span><span class="live-nummatch">589</span>
    <span class="badge live-drawname" style="x">DH S08</span><span class="live-step">A Tr 5</span>
    <div class="live-pair live-pair-h"><a class="ic-click player player-1" href="#">PETIT Hugo - +55-V5 - P10 - OFPBAD54</a></div>
    <div class="live-pair live-pair-v"><a class="ic-click player player-2" href="#">DURAND Inès - Sen - P11 - BNV54</a></div></div>`);
  assert.strictEqual(row.num, 589);
  assert.strictEqual(row.draw, "DH S08");
  assert.strictEqual(row.status, "match-warm");
  assert.deepStrictEqual(row.a, [{ n: "PETIT Hugo", i: "+55-V5 - P10 - OFPBAD54" }]);
});

test("ignores other tournaments and courts that are not in the hall", () => {
  const h = harness();
  h.tracker.handle("matchlive", match({ eventid: 8 }));
  h.tracker.handle("matchlive", match({ court: 9 }));
  h.tracker.handle("matchlive", match({ court: "Minipoêles" }));
  assert.strictEqual(h.of("court").length, 0);
});

test("a repeated match does not redraw its court and subscribes once", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("match", match());
  assert.strictEqual(h.of("court").length, 1);
  assert.strictEqual(h.sent.filter((e) => e[0] === "livescore").length, 1);
});

test("keeps sides stable when players change ends", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("score", { event: 7, match: 10, pair_left: "2", pair_right: "1", score: "5-3" });
  assert.deepStrictEqual(h.of("score")[0][2], [[3, 5]]);
});

test("a repeated fin ends the match once and names the winner", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  const fin = { event: 7, match: 10, pair_win: "2", score: "11-15 7-15" };
  h.tracker.handle("fin", fin);
  h.tracker.handle("fin", fin);
  assert.deepStrictEqual(h.of("end").map((c) => c.slice(0, 3)), [["end", 2, { winner: 1, final: "11-15 7-15", reason: null }]]);
  h.timers.forEach((run) => run());
  assert.deepStrictEqual(h.of("court").at(-1), ["court", 2, null]);
});

test("an abandon ends with its reason and the score so far", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("fin", { event: 7, match: 10, code: -1, court: 2, pair_win: "1", score: "15-12 8-3 ab" });
  assert.deepStrictEqual(h.of("end").map((c) => c.slice(0, 3)), [["end", 2, { winner: 0, final: "15-12 8-3", reason: "ab" }]]);
});

test("an abandon before any point has no score", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("fin", { event: 7, match: 10, pair_win: "2", score: "ab" });
  assert.deepStrictEqual(h.of("end")[0][2], { winner: 1, final: null, reason: "ab" });
});

test("a fin arriving late after delmatch still shows the result", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("delmatch", { event: 7, match: 10 });
  h.tracker.handle("fin", { event: 7, match: 10, pair_win: "1", score: "15-9 15-7" });
  h.timers.shift()();
  assert.strictEqual(h.of("end").length, 1);
});

test("a fin arriving after the next match took the court still ends it", () => {
  const h = harness();
  h.tracker.handle("matchlive", match({ pair1: { id: 1, player1: player("MARTIN", "Léa", "CSJBAD57") } }));
  h.tracker.handle("delmatch", { event: 7, match: 10 });
  h.tracker.handle("matchlive", match({ number: 11 }));
  h.tracker.handle("fin", { event: 7, match: 10, pair_win: "1", score: "15-9 15-7" });
  const [, court, result, ended] = h.of("end")[0];
  assert.deepStrictEqual([court, result, ended.num], [2, { winner: 0, final: "15-9 15-7", reason: null }, 10]);
  h.timers.forEach((run) => run());
  assert.deepStrictEqual(h.of("court").at(-1)[2].num, 11);
});

test("a fin arriving minutes after delmatch shows the result on the free court", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("delmatch", { event: 7, match: 10 });
  h.timers.shift()();
  h.timers.shift()();
  assert.deepStrictEqual(h.of("court").at(-1), ["court", 2, null]);
  h.tracker.handle("fin", { event: 7, match: 10, pair_win: "2", score: "9-15 7-15" });
  assert.strictEqual(h.of("court").at(-1)[2].num, 10);
  assert.strictEqual(h.of("end").length, 1);
  h.timers.shift()();
  assert.deepStrictEqual(h.of("court").at(-1), ["court", 2, null]);
});

test("delmatch without fin frees the court without a result", () => {
  const h = harness();
  h.tracker.handle("matchlive", match());
  h.tracker.handle("delmatch", { event: 7, match: 10 });
  h.timers.shift()();
  h.timers.shift()();
  assert.strictEqual(h.of("end").length, 0);
  assert.deepStrictEqual(h.of("court").at(-1), ["court", 2, null]);
});

test("club codes learned from rows reach later matches", () => {
  const h = harness();
  h.tracker.handle("event_currentmatchs", { event: 7, matchs: [{ html: { num: 1, pair1: "<p>MARTIN Léa<span>Sen - N2 - CSJBAD57</span></p>", pair2: "" } }] });
  h.tracker.handle("matchlive", match());
  assert.strictEqual(h.of("court")[0][2].a[0].i, "Sen - N2 - CSJBAD57");
});

test("schedule drift comes from event_updatelive", () => {
  const h = harness();
  h.tracker.handle("event_updatelive", { event: 7, data: { late: "Avance de 6 min" } });
  assert.strictEqual(h.of("header").at(-1)[1].drift, "Avance de 6 min");
});

const PASTE = `Déroulement
5
NO MATCH
00:00
18:30 (25 min)

1
1
MX S4
Poule unique
A Tr 1
MARTIN Léa - U19-Jun - D8 - CSJBAD57

PETIT Hugo - +35-V1 - D7 - SBC57

DUPONT Paul - Sen - D8 - BVB57

DURAND Inès - Sen - D7 - BVB57

0 vlts

0 mn


2
2
DH S1
Poule unique
A Tr 1
MOREAU Luc - Sen - R6 - BVB57

LE GALL Marc - Sen - R5 - SBC57

0 vlts

0 mn

19:20

1
11
MX S4
Poule unique
A Tr 2
Vainqueur match 2


Perdant match 1


0 vlts

0 mn

2
12
MX S4
Poule unique
A Tr 2
MARTIN Léa - U19-Jun - D8 - CSJBAD57

PETIT Hugo - +35-V1 - D7 - SBC57

Perdant match 1


0 vlts

0 mn

Notifications`;

test("reads matches from a pasted Déroulement page", () => {
  const rows = parsePaste(PASTE.replaceAll("\n", "\r\n"));
  assert.deepStrictEqual(rows.map((r) => [r.num, r.draw, r.round, r.a.length, r.b.length]), [
    [1, "MX S4", "A Tr 1", 2, 2], [2, "DH S1", "A Tr 1", 1, 1], [11, "MX S4", "A Tr 2", 1, 1], [12, "MX S4", "A Tr 2", 2, 1],
  ]);
  assert.deepStrictEqual(rows[0].a[1], { n: "PETIT Hugo", i: "+35-V1 - D7 - SBC57" });
  assert.deepStrictEqual(rows[2].b, [{ n: "Perdant match 1", i: "" }]);
  assert.deepStrictEqual(parsePaste("rien à voir"), []);
});

test("pasted matches fill the queue, then the feed takes over", () => {
  const h = harness(withPasted({ upcoming: [[99, {}]] }, parsePaste(PASTE)));
  h.tracker.start();
  assert.deepStrictEqual(h.of("queue").at(-1)[1].map((m) => m.num), [1, 2, 11, 12]);
  h.tracker.handle("matchlive", match({ number: 1 }));
  assert.deepStrictEqual(h.of("queue").at(-1)[1].map((m) => m.num), [2, 11, 12]);
  assert.strictEqual(h.of("court")[0][2].a[0].i, "U19-Jun - D8 - CSJBAD57");
});
