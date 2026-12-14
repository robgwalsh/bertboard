// Photographs the running web app's drawing of the mainboard, as a reader
// zoomed in on it sees it: the app itself in a headless browser, chips,
// capacitors, wires and all, which the review's own render leaves out.
//
//   node scripts/shoot-board.mjs OUT.png [X Y WIDTH HEIGHT] [--scale N]
//   node scripts/shoot-board.mjs OUT.png --chip PATH [--zoom N] [--at X,Y] [--whole]
//        [--play GAME [--running]] [--flight N]
//
// With --chip it photographs a chip opened instead: PATH is the part of the
// board to open (cpu, ppu, wram, vram, decoder, latch, prg, chr), and any
// unit of it to keep explained, as cpu/pulse1; or board, to open nothing. It shows the whole panel, close
// up on the die as it opens; --whole shows the whole package; --zoom N
// presses the zoom-in key N times; and --at points at a place, in fractions
// of the drawing's width and height, to see what it lights and says. --play
// starts one of the games made here first, by its title, and pauses it, or
// with --running leaves it running and prints the frame rate it keeps.
// --flight photographs the move into the chip instead, and the one back out,
// each stopped at N moments: OUT-in-1.png to OUT-in-N.png, and OUT-out-1.png
// on. It first prints how each goes unstopped: the wait before it starts and
// its longest gap between two pictures.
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
        "usage: node scripts/shoot-board.mjs OUT.png [X Y WIDTH HEIGHT] [--scale N]\n" +
            "       node scripts/shoot-board.mjs OUT.png --chip PATH [--zoom N] [--at X,Y] [--whole] [--play GAME [--running]] [--flight N]",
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

/** Takes the option `name` and its value out of the arguments. */
function option(name) {
    const at = args.indexOf(name);
    return at === -1 ? undefined : args.splice(at, 2)[1];
}

const scale = Number(option("--scale") ?? 2);
const chip = option("--chip");
const zoom = Number(option("--zoom") ?? 0);
const pointAt = option("--at")?.split(",").map(Number);
const game = option("--play");
const flight = Number(option("--flight") ?? 0);

/** Takes the switch `name` out of the arguments, and says whether it was there. */
function flag(name) {
    const at = args.indexOf(name);
    return at !== -1 && args.splice(at, 1).length === 1;
}

const whole = flag("--whole");
const running = flag("--running");
if ((args.length !== 1 && args.length !== 5) || !(scale > 0)) {
    usage();
}
if (
    (chip === undefined &&
        (zoom > 0 ||
            whole ||
            pointAt !== undefined ||
            game !== undefined ||
            flight > 0)) ||
    (running && game === undefined)
) {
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
    // A chip is shown as a reader at a usual window has it.
    const view =
        chip === undefined
            ? { width: 2400, height: 1500 }
            : { width: 1600, height: 1000 };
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
    /** The board, or the box of it asked for. */
    const shootBoard = async () => {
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
        return page.send("Page.captureScreenshot", {
            format: "png",
            clip,
            captureBeyondViewport: true,
        });
    };

    /** The moves into `part` and back out, timed, then photographed at `flight` moments each. */
    const shootFlights = async (press, part) => {
        // The app's own scenes move; the page's other animations do not matter.
        const moving = `[...document.querySelectorAll(".xray__zoom")].flatMap((scene) => scene.getAnimations({ subtree: true })).filter((animation) => animation.effect?.getTiming().fill === "both")`;
        const ways = [
            ["in", `[data-chip="${part}"]`],
            ["out", ".xray__crumbs button"],
        ];
        const started = `(async () => {
          for (let tries = 0; tries < 400; tries++) {
            if (${moving}.length > 0) { return true; }
            await new Promise((done) => requestAnimationFrame(done));
          }
          return false;
        })()`;
        for (const [way, selector] of ways) {
            const timing = evaluate(`(async () => {
          const start = performance.now();
          let began, last, longest = 0, at = 0;
          while (performance.now() - start < 5000) {
            const now = await new Promise((done) => requestAnimationFrame(done));
            const flying = ${moving}.length > 0;
            if (flying) {
              began ??= now;
              if (now - (last ?? now) > longest) { longest = now - last; at = last - began; }
              last = now;
            } else if (began !== undefined) {
              break;
            }
          }
          return began === undefined ? undefined : [began - start, last - began, longest, at].map(Math.round);
        })()`);
            await press(selector);
            const [wait, took, longest, at] = (await timing) ?? [];
            console.log(
                `shoot-board: ${way}: ${wait} ms to start, ${took} ms moving, at most ${longest} ms between pictures (${at} ms in)`,
            );
            await sleep(500);
        }
        for (const [way, selector] of ways) {
            await press(selector);
            if (!(await evaluate(started))) {
                throw new Error(`the way ${way} was not shown as a move`);
            }
            for (let moment = 1; moment <= flight; moment++) {
                await evaluate(`(() => {
              for (const animation of ${moving}) {
                animation.pause();
                animation.currentTime = (animation.effect.getTiming().duration * ${moment}) / ${flight + 1};
              }
            })()`);
                await sleep(250);
                const { data } = await page.send("Page.captureScreenshot", {
                    format: "png",
                });
                writeFileSync(
                    out.replace(/(\.png)?$/, `-${way}-${moment}.png`),
                    Buffer.from(data, "base64"),
                );
            }
            await evaluate(
                `(() => { for (const animation of ${moving}) { animation.finish(); } })()`,
            );
            await sleep(500);
        }
    };

    /** The page with a chip opened. */
    const shootChip = async () => {
        const press = async (selector) => {
            const pressed = await evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          element?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          return element !== null;
        })()`);
            if (!pressed) {
                throw new Error(`the app drew nothing at ${selector}`);
            }
        };
        const [part, ...units] = chip.split("/");
        if (game !== undefined) {
            await evaluate(
                `[...document.querySelectorAll("button")].find((button) => button.textContent.trim() === "Play")?.click()`,
            );
            await sleep(500);
            await press(`[aria-label="Play ${game}"]`);
            // It is built from its source, and gets past its first frames.
            await sleep(6000);
            if (!running) {
                await press('[aria-label="Pause"]');
            }
        }
        if (flight > 0) {
            await shootFlights(press, part);
        }
        if (part !== "board") {
            await press(`[data-chip="${part}"]`);
        }
        for (const unit of units) {
            await sleep(500);
            await press(`[data-block="${unit}"]`);
        }
        // It moves in to the die, and its metal loads.
        await sleep(2500);
        if (whole) {
            await press('[aria-label="Fit the whole drawing"]');
        }
        for (let times = 0; times < zoom; times++) {
            await press('[aria-label="Zoom in"]');
        }
        await sleep(500);
        if (pointAt !== undefined) {
            const [x, y] = await evaluate(`(() => {
          const { left, top, width, height } = document.querySelector(".chip-drawing, .xray__zoom").getBoundingClientRect();
          return [left + width * ${pointAt[0]}, top + height * ${pointAt[1]}];
        })()`);
            await page.send("Input.dispatchMouseEvent", {
                type: "mouseMoved",
                x,
                y,
            });
            await sleep(400);
        }
        if (running) {
            const rate = await evaluate(`new Promise((done) => {
          const start = performance.now();
          let frames = 0;
          const count = (now) => {
            frames++;
            if (now - start < 4000) {
              requestAnimationFrame(count);
            } else {
              done((frames * 1000) / (now - start));
            }
          };
          requestAnimationFrame(count);
        })`);
            console.log(
                `shoot-board: ${rate.toFixed(1)} pictures a second with ${game} running`,
            );
        }
        return page.send("Page.captureScreenshot", { format: "png" });
    };

    const shot = await (chip === undefined ? shootBoard() : shootChip());
    writeFileSync(out, Buffer.from(shot.data, "base64"));
    console.log(
        chip === undefined
            ? `shoot-board: ${out} (${Math.round(box[2] * scale)} x ${Math.round(box[3] * scale)})`
            : `shoot-board: ${out}`,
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
