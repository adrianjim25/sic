// Test place two: the tool answers only on the local machine (ADR 0001).

import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { connect } from "node:net";
import { networkInterfaces, type NetworkInterfaceInfo } from "node:os";

import { copyOfFixture } from "../fixtures/copy.ts";
import { startTool } from "./tool.ts";

test("the tool answers on the local machine and refuses connections through any other address", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const local = await get({ host: "127.0.0.1", port: tool.port });
  assert.equal(local.status, 200);

  const others = Object.values(networkInterfaces())
    .flat()
    .filter((i): i is NetworkInterfaceInfo => i !== undefined && !i.internal)
    .map((i) => i.address);
  if (others.length === 0) {
    t.skip("this machine has no network address other than its own loopback");
    return;
  }
  for (const address of others) {
    await assert.rejects(
      get({ host: address, port: tool.port, family: address.includes(":") ? 6 : 4 }),
      (error: NodeJS.ErrnoException) => {
        assert.ok(
          ["ECONNREFUSED", "EADDRNOTAVAIL", "ENETUNREACH", "EHOSTUNREACH"].includes(error.code ?? ""),
          `connecting through ${address} should be refused, got ${error.code}`,
        );
        return true;
      },
      `the tool must not answer through ${address}`,
    );
  }
});

test("a request that names another host is refused, so a web page cannot read the Library through the browser", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  for (const host of [`localhost:${tool.port}`, `127.0.0.1:${tool.port}`]) {
    const response = await get({ host: "127.0.0.1", port: tool.port, headers: { host } });
    assert.equal(response.status, 200, `Host: ${host} is the local machine`);
  }

  for (const host of ["attacker.example", `attacker.example:${tool.port}`, `localhost.attacker.example:${tool.port}`]) {
    const response = await get({ host: "127.0.0.1", port: tool.port, headers: { host } });
    assert.equal(response.status, 403, `Host: ${host} must be refused`);
    assert.doesNotMatch(response.body, /huerto/i, "no Library text is sent");
  }
});

function get(options: {
  host: string;
  port: number;
  family?: number;
  headers?: Record<string, string>;
}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ ...options, path: "/", method: "GET", timeout: 3000 }, (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("timeout", () => req.destroy(Object.assign(new Error("timed out"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

test("a malformed request is refused and the tool keeps answering", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const host = `127.0.0.1:${tool.port}`;
  const malformed = await rawGet(tool.port, "//[", host);
  assert.match(malformed, /^HTTP\/1\.1 400 /, "a target that is not a path gets 400");

  const after = await get({ host: "127.0.0.1", port: tool.port });
  assert.equal(after.status, 200, "the Reader still answers afterwards");
});

/** A GET written by hand, so that the request target reaches the tool exactly as given. */
function rawGet(port: number, target: string, host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: "127.0.0.1", port }, () => {
      socket.write(`GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
    });
    let reply = "";
    socket.setEncoding("utf8").on("data", (chunk) => (reply += chunk));
    socket.on("end", () => resolve(reply));
    socket.on("error", reject);
    socket.setTimeout(3000, () => socket.destroy(new Error("timed out")));
  });
}
