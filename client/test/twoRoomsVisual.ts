import assert from "node:assert";
import { TwoRoomsVisual } from "../src/world/twoRoomsVisual";

const ev: string[] = [];
const v = new TwoRoomsVisual((e, f) => ev.push(e + ":" + (f ?? "")));
const gf = [{ id: "tr_a_3_4", pos: [30, 0, 40] as [number, number, number], facade: "collapsed_tunnel" as const }];
v.sync(gf); v.sync(gf);
assert.deepEqual(ev, ["appear:collapsed_tunnel"], "appear fires once");
for (let i = 0; i < 20; i++) v.update(0.1);
assert.ok(v.active && v.group.children.length === 1, "mound built");
v.sync(undefined); // Reality Check / clasp resolved
assert.equal(ev[1], "resolve:");
for (let i = 0; i < 30; i++) v.update(0.1);
assert.equal(v.group.children.length, 0, "mound removed after fade");
v.sync([{ id: "tr_a_3_4", pos: [30, 0, 40], facade: "open_hall" }]);
assert.equal(ev[2], "appear:open_hall");
v.dispose();
console.log("twoRoomsVisual ok");
import { isPrivateVoiceText } from "../src/ui/twoRoomsNote";
assert.ok(isPrivateVoiceText("Saw a steady lamp just past the west turn."));
assert.ok(isPrivateVoiceText("Dana? Over here. Near the north timber."));
assert.ok(!isPrivateVoiceText("Caught it.") && !isPrivateVoiceText("Door is locked."));
console.log("privateVoice tell ok");
