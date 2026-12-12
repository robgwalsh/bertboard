// Photographs the running web app's drawing of the mainboard, as a reader
// zoomed in on it sees it: the app itself in a headless browser, chips,
// capacitors, wires and all, which the review's own render leaves out.
//
//   node scripts/shoot-board.mjs OUT.png [X Y WIDTH HEIGHT] [--scale N]
//
// Uses the dev server already running (pnpm dev, at $BOARD_URL or
// http://localhost:5173/), or serves web/ with Vite's itself (the core's
// wasm must be built: pnpm wasm), and opens its home page, which is the Hardware panel alone, in a
// headless Chrome ($BROWSER, or the one installed in the usual place),
// and writes OUT.png: the whole board, or the box given in the pixels of the
// NES-CPU-07's photograph, as its config's boxes are, at N screen pixels to
// one of the photograph's (2 by default). Stops the browser, and the server
// if it started one, and deletes the browser's profile before it exits.
//
// The browser is driven over a pipe, not a port, so that it cannot outlive
// this script: Chrome exits when its end of the pipe closes, however the
// script ended. Started by an administrator, Chrome (and Edge) would start
// itself again without those rights and exit, leaving a browser this script
// neither knows nor can stop; --do-not-de-elevate keeps it the one process.

import { spawn, spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BOARD = "nes-cpu-07";
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function usage() {
    console.error(
        "usage: node scripts/shoot-board.mjs OUT.png [X Y WIDTH HEIGHT] [--scale N]",
    );
    process.exit(2);
}

function browserPath() {
    const candidates = [
        process.env.BROWSER,
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/usr/bin/chromium",
        "/usr/bin/google-chrome",
    ];
    const found = candidates.find(
        (candidate) => candidate && existsSync(candidate),
    );
    if (!found) {
        throw new Error("Chrome was not found; set BROWSER to it");
    }
    return found;
}

/** A port nothing listens on. */
function freePort() {
    return new Promise((done, fail) => {
        const server = createServer();
        server.once("error", fail);
        server.listen(0, "127.0.0.1", () => {
            const { port } = server.address();
            server.close(() => done(port));
        });
    });
}

/** Waits until `url` answers, for at most `seconds`. */
async function answers(url, seconds) {
    for (let tries = 0; tries < seconds * 4; tries++) {
        try {
            const response = await fetch(url);
            if (response.ok) {
                return response;
            }
        } catch {
            // Not listening yet.
        }
        await sleep(250);
    }
    throw new Error(`${url} did not answer in ${seconds} s`);
}

/** Stops a process this script started, and what it started, before returning. */
function stop(child) {
    if (child.pid === undefined || child.exitCode !== null) {
        return;
    }
    if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            timeout: 10_000,
        });
    } else {
        child.kill("SIGTERM");
    }
}

/** Starts a headless browser with its DevTools on a pipe: `send` a command, and wait for its answer. */
function startBrowser(profile) {
    const child = spawn(
        browserPath(),
        [
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--do-not-de-elevate",
            `--user-data-dir=${profile}`,
            "--remote-debugging-pipe",
            "about:blank",
        ],
        // Chrome reads commands from descriptor 3 and answers on 4.
        { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
    );
    const [, , , commands, replies] = child.stdio;
    const waiting = new Map();
    let next = 0;
    let gone;
    const exited = new Promise((done) => {
        const end = (reason) => {
            gone ??= new Error(reason);
            for (const { fail } of waiting.values()) {
                fail(gone);
            }
            waiting.clear();
            done();
        };
        child.once("error", (error) =>
            end(`the browser did not start: ${error.message}`),
        );
        child.once("exit", () => end("the browser exited"));
    });
    // The browser closing its end is reported by its exit.
    commands.on("error", () => {});
    replies.on("error", () => {});

    let unread = "";
    replies.setEncoding("utf8");
    replies.on("data", (text) => {
        const messages = (unread + text).split("\0");
        unread = messages.pop();
        for (const message of messages.map((each) => JSON.parse(each))) {
            const answer = waiting.get(message.id);
            if (answer !== undefined) {
                waiting.delete(message.id);
                if (message.error) {
                    answer.fail(new Error(message.error.message));
                } else {
                    answer.done(message.result);
                }
            }
        }
    });

    const send = (method, params = {}, sessionId = undefined) =>
        new Promise((done, fail) => {
            if (gone) {
                fail(gone);
                return;
            }
            const id = ++next;
            waiting.set(id, { done, fail });
            commands.write(
                `${JSON.stringify({ id, method, params, sessionId })}\0`,
            );
        });
    return {
        /** The browser's one page, taking the same commands. */
        async page() {
            const { targetInfos } = await send("Target.getTargets");
            const target = targetInfos.find(({ type }) => type === "page");
            if (target === undefined) {
                throw new Error("the browser opened no page");
            }
            const { sessionId } = await send("Target.attachToTarget", {
                targetId: target.targetId,
                flatten: true,
            });
            return {
                send: (method, params) => send(method, params, sessionId),
            };
        },
        /** Closes the browser and waits until it is gone, stopping it if it does not go. */
        async close() {
            send("Browser.close").catch(() => {});
            await Promise.race([exited, sleep(5000)]);
            if (!gone) {
                stop(child);
                await Promise.race([exited, sleep(5000)]);
            }
            if (!gone) {
                throw new Error(
                    `the browser is still running: process ${child.pid}`,
                );
            }
        },
    };
}

const args = process.argv.slice(2);
const scaleAt = args.indexOf("--scale");
const scale = scaleAt === -1 ? 2 : Number(args.splice(scaleAt, 2)[1]);
if ((args.length !== 1 && args.length !== 5) || !(scale > 0)) {
    usage();
}
const out = resolve(args[0]);
const config = JSON.parse(
    readFileSync(join(root, "scripts", "boards", `${BOARD}.json`), "utf8"),
);
const photoBoard = Object.values(config.regions)[0].places.board;
const box = args.length === 5 ? args.slice(1).map(Number) : photoBoard;
if (
    box.some((value) => !Number.isFinite(value)) ||
    box[2] <= 0 ||
    box[3] <= 0
) {
    usage();
}
if (!existsSync(join(root, "web", "pkg", "nes_wasm_bg.wasm"))) {
    throw new Error("the core's wasm is not built: run pnpm wasm in web/");
}

const profile = mkdtempSync(join(tmpdir(), "shoot-board-"));
let server;
let browser;
try {
    let site = process.env.BOARD_URL ?? "http://localhost:5173/";
    if (!(await answers(site, 1).catch(() => undefined))) {
        // Vite allows one dev server a project, so this is the only one.
        const serverPort = await freePort();
        const vite = join(
            root,
            "web",
            "node_modules",
            "vite",
            "bin",
            "vite.js",
        );
        server = spawn(
            process.execPath,
            [
                vite,
                "--port",
                String(serverPort),
                "--strictPort",
                "--host",
                "127.0.0.1",
            ],
            {
                cwd: join(root, "web"),
                stdio: "ignore",
            },
        );
        site = `http://127.0.0.1:${serverPort}/`;
        await answers(site, 60);
    }

    browser = startBrowser(profile);
    const page = await browser.page();
    const evaluate = async (expression) => {
        const { result, exceptionDetails } = await page.send(
            "Runtime.evaluate",
            {
                expression,
                returnByValue: true,
                awaitPromise: true,
            },
        );
        if (exceptionDetails) {
            throw new Error(
                exceptionDetails.exception?.description ??
                    exceptionDetails.text,
            );
        }
        return result.value;
    };

    // A tall window, so the board, fitted to the page's height, is drawn big;
    // the device's scale then makes each of the photograph's pixels `scale`.
    const view = { width: 2400, height: 1500 };
    await page.send("Emulation.setDeviceMetricsOverride", {
        ...view,
        deviceScaleFactor: 1,
        mobile: false,
    });
    await page.send("Page.enable");
    await page.send("Page.navigate", { url: site });
    const board = "svg.xray__svg--board .mobo__pcb";
    let drawn = false;
    for (let tries = 0; tries < 240 && !drawn; tries++) {
        await sleep(250);
        drawn = await evaluate(
            `document.querySelector(${JSON.stringify(board)}) !== null`,
        );
    }
    if (!drawn) {
        throw new Error(
            `the app did not draw the board: ${await evaluate("document.body.innerText.slice(0, 300)")}`,
        );
    }
    await evaluate("document.fonts.ready.then(() => true)");
    // Where the board is on the page, in CSS pixels: the photograph's board box.
    const onPage = async () =>
        evaluate(`(() => {
      const { left, top, width, height } = document.querySelector(${JSON.stringify(board)}).getBoundingClientRect();
      return [left, top, width, height];
    })()`);
    const [, , fitted] = await onPage();
    const factor = (scale * photoBoard[2]) / fitted;
    await page.send("Emulation.setDeviceMetricsOverride", {
        ...view,
        deviceScaleFactor: factor,
        mobile: false,
    });
    await sleep(500);
    const [left, top, width] = await onPage();
    const each = width / photoBoard[2];
    const clip = {
        x: left + (box[0] - photoBoard[0]) * each,
        y: top + (box[1] - photoBoard[1]) * each,
        width: box[2] * each,
        height: box[3] * each,
        scale: 1,
    };
    const shot = await page.send("Page.captureScreenshot", {
        format: "png",
        clip,
        captureBeyondViewport: true,
    });
    writeFileSync(out, Buffer.from(shot.data, "base64"));
    console.log(
        `shoot-board: ${out} (${Math.round(box[2] * scale)} x ${Math.round(box[3] * scale)})`,
    );
} finally {
    if (server) {
        stop(server);
    }
    await browser?.close();
    // The browser lets go of its profile a moment after it stops.
    for (let tries = 0; tries < 20; tries++) {
        try {
            rmSync(profile, { recursive: true, force: true });
            break;
        } catch {
            await sleep(250);
        }
    }
}
