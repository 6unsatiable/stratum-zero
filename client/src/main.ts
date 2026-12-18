import "./ui/ui.css";
import { Game } from "./game/game";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const root = document.getElementById("ui") as HTMLElement;
new Game(canvas, root);
