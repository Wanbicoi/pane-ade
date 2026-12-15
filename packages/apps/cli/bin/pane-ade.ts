#!/usr/bin/env bun
import { runProgram } from "./program.ts";

await runProgram([process.execPath, Bun.main]);
