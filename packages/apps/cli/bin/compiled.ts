/*
 * The entry of the compiled single binary (`scripts/build/binary.ts` builds it): the program
 * with its client, its host modules, its source and its ripgrep inside. It starts as `pane-ade ...` and, by
 * itself, as `pane-ade child ...`.
 */
import { CLIENT_FILES } from "pane-ade:client-files";
import { HOST } from "pane-ade:host";
import SOURCE_ARCHIVE from "pane-ade:source";
import { embedHost } from "@pane-ade/loader";
import { embeddedClient } from "@pane-ade/server";
import { runProgram } from "./program.ts";
import { embeddedSource } from "./source.ts";

embedHost(HOST);
embeddedClient.files = CLIENT_FILES;
embeddedSource.archive = SOURCE_ARCHIVE;
await runProgram([process.execPath]);
