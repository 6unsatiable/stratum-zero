import "./ui/ui.css";
import { Game } from "./game/game";
import { initTelemetry } from "./ops/telemetry";

initTelemetry(); // first, so errors during Game construction are captured

const canvas = document.getElementById("game") as HTMLCanvasElement;
const root = document.getElementById("ui") as HTMLElement;
new Game(canvas, root);
