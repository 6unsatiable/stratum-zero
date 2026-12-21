/** Sound lab (client/soundlab.html): a play button per enemy voice, through the real AudioEngine, so voices can be auditioned without a game. */
import { AudioEngine } from "./engine/audio";
const audio = new AudioEngine();
const ENEMIES: [string, string][] = [
  ["lamp_eater", "Lamp Eater: backwards lamp hiss, wet inhale, snuff"], ["hollow_miner", "Hollow Miner: silent while disguised, only the unmask makes noise"],
  ["tessellate", "Tessellate: ringing sheet-metal plates"], ["scrivener", "Scrivener: frantic pen scratch"], ["surveyor", "Surveyor: even rod clacks, chalk snap"],
  ["tick_heap", "Tick Heap: hundreds of ticking shells"], ["weight", "The Weight: creaking timber, slow breath, the drop"], ["shadowcaster", "Shadowcaster: film projector ratchet"],
  ["static_husk", "Static Husk: choking inside the static"], ["matron_static", "Matron Static: a wrong lullaby on a dead radio (new voice)"], ["mimic", "Mimic: joints cracking"],
  ["grinning_man", "Grinner: chattering teeth"], ["spiral_hound", "Spiral Hound: snapping jaws"], ["alpha_spiral", "Alpha Spiral: bigger, lower, howls (new voice)"],
  ["shadow_tall", "Tall Shadow: deep drop and creaking"], ["eye_cluster", "Eye Cluster: wet blinks and a whine"], ["whisperer", "Whisperer: nails on slate"],
  ["foreman", "Foreman: breathing through a respirator"], ["occupant", "Occupant: the floor creaks, a held breath (new voice)"],
];
const KINDS: [string, "idle" | "alert" | "attack"][] = [["Idle", "idle"], ["Tell", "alert"], ["Attack", "attack"]];
const dist = document.getElementById("dist") as HTMLInputElement, dv = document.getElementById("dv")!;
dist.oninput = () => { dv.textContent = `${dist.value} m`; };
const app = document.getElementById("app")!;
for (const [id, label] of ENEMIES) {
  const h = document.createElement("h2"); h.textContent = label; app.append(h);
  for (const [name, kind] of KINDS) {
    if (id === "hollow_miner" && kind !== "attack") { const b = document.createElement("button"); b.textContent = `${name} (silent)`; b.onclick = () => void play(id, kind); app.append(b); continue; }
    const b = document.createElement("button"); b.textContent = name; b.onclick = () => void play(id, kind); app.append(b);
  }
}
async function play(id: string, kind: "idle" | "alert" | "attack") {
  await audio.unlock();
  // hear the voice alone: silence the cave drone and music
  const g = audio as unknown as { ambG: GainNode; musicG: GainNode }; g.ambG.gain.value = 0; g.musicG.gain.value = 0;
  audio.setListener([0, 1.6, 0], 0);
  audio.enemy(id, kind, [0, 1.2, -Number(dist.value)]);
}
