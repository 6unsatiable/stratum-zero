import { generateLevel } from "@stratum/shared";
import { connect } from "./net/wsClient";

const level = generateLevel(1, 1);
console.log(`floor 1 generated: ${level.w}x${level.h}`);
connect();
