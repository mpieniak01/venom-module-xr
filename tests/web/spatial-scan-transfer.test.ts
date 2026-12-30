import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {QuestScanTransfer, TransferError, mapReceipt, poseProgress} from "../../web-next/spatial-scan-transfer.ts";
import type {SceneCapture} from "../../web-next/spatial-capture.ts";

const token = "smx2_" + "a".repeat(43);
const map = JSON.stringify({layers:[{values:"x".repeat(1024*1024+10)}]});
const capture: SceneCapture = {map, mapId:"quest-test", layerCount:1, tracking:"tracked", poses:JSON.stringify({samples:[{
  frame_id:"local-test", captured_ms:123.75, tracking_state:"tracked", position:[1,2,3], rotation_xyzw:[0,0,0,1],
}]})};
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function server() {
  const chunks: Buffer[] = [];
  let committed: string | null = null;
  let progress: Record<string,unknown> | null = null;
  let failChunk = false;
  let failCommit = false;
  let wrongSession = false;
  let invalidAck: "map" | "sequence" | null = null;
  let committedWrites = 0;
  let status = "open";
  const urls: string[] = [];
  const request = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input),"https://vision.local");
    urls.push(url.pathname + url.search);
    assert.equal(url.searchParams.get("source"),"quest");
    assert.equal(new Headers(init?.headers).get("authorization"),"Bearer " + token);
    assert.equal(url.searchParams.has("token"),false);
    assert.equal(init?.redirect,"error");
    const route = url.pathname.split("/").at(-1);
    if (route === "progress") {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.seq, progress ? Number(progress.seq) + 1 : 0);
      progress = body;
    } else if (route === "chunks") {
      const seq = Number(url.searchParams.get("seq"));
      const part = Buffer.from(init?.body as Uint8Array);
      assert.equal(new Headers(init?.headers).get("x-chunk-sha256"),sha(part));
      assert(part.length <= 1024*1024);
      if (seq < chunks.length && !chunks[seq].equals(part)) return new Response(null,{status:409});
      if (seq === chunks.length) chunks.push(part);
      if (failChunk) { failChunk = false; throw Error("connection interrupted after storing chunk"); }
    } else if (route === "commit") {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.format,"map");
      assert.equal(body.chunk_count,chunks.length);
      assert.equal(body.sha256,sha(Buffer.concat(chunks)));
      committed = body.sha256;
      committedWrites++;
      if (failCommit) { failCommit = false; throw Error("commit acknowledgement lost"); }
    }
    return Response.json({session_id:wrongSession?"other":"session-1",source:"quest",session_status:status,status:committed?(status === "finished" ? "published" : "ready"):"waiting",
      progress, transfer:{next_seq:committed && invalidAck === "sequence" ? chunks.length + 1 : chunks.length,received_bytes:chunks.reduce((n,chunk)=>n+chunk.length,0),committed_sha256:committed,
      chunk_count:committed?chunks.length:null,format:committed?"map":null},
      map:committed?(invalidAck === "map" ? {} : {map_id:"scan-session-1-quest",revision:"staged"}):null});
  };
  return {request, urls, chunks, interruptChunk:()=>{failChunk=true;}, interruptCommit:()=>{failCommit=true;},
    invalidateAck:(kind: "map" | "sequence")=>{invalidAck=kind;}, wrongSession:()=>{wrongSession=true;}, close:()=>{status="cancelled";}, publish:()=>{status="finished";}, getProgress:()=>progress, getCommits:()=>committedWrites};
}
const reject = (issue: string) => (error: unknown) => error instanceof TransferError && error.issue===issue;

test("retry replays hashed chunks and verifies exact bytes, final progress and commit after lost acknowledgement", async () => {
  const mock = server();
  const client = new QuestScanTransfer("session-1",token,mock.request as typeof fetch);
  await client.pair();
  mock.interruptChunk();
  await assert.rejects(client.upload(capture,()=>{}), reject("network"));
  assert.equal(mock.chunks.length,1);
  mock.interruptCommit();
  await assert.rejects(client.upload(capture,()=>{}), reject("network"));
  const view = await client.upload(capture,()=>{});
  assert.equal(view.status,"ready");
  const resumed = await new QuestScanTransfer("session-1", token, mock.request as typeof fetch).pair();
  assert.deepEqual(mapReceipt(resumed), {sessionId:"session-1", mapId:"scan-session-1-quest", revision:"staged", status:"pending"});
  assert.throws(() => mapReceipt({...resumed, map:{map_id:"../invalid",revision:"staged"}}),reject("conflict"));
  assert.throws(() => mapReceipt({...resumed, transfer:{...resumed.transfer, received_bytes:1}}),reject("conflict"));
  mock.publish();
  const published = await new QuestScanTransfer("session-1", token, mock.request as typeof fetch).pair();
  assert.equal(mapReceipt(published).status,"published");
  assert.equal((await client.upload(capture,()=>{})).status,"published");
  assert.equal(mock.getCommits(),1);
  assert.equal(Buffer.concat(mock.chunks).toString(),map);
  assert.equal(mock.urls.filter(url=>url.includes("seq=0")).length,2);
  assert.deepEqual(mock.getProgress()?.pose,{kind:"headset",tracking:"tracked",position_m:[1,2,3],orientation:[0,0,0,1]});
  assert.equal(mock.getProgress()?.clock_id,"webxr-frame-monotonic");
  assert.equal(mock.getProgress()?.monotonic_ms,124);
  assert.equal(mock.getProgress()?.frame_id,"local-test");
});

test("wrong and closed sessions, malformed tokens and conflicting resumed bytes fail closed", async () => {
  assert.throws(()=>new QuestScanTransfer("../session",token),reject("invalid"));
  assert.throws(()=>new QuestScanTransfer("session-1","bad"),reject("invalid"));
  const wrong = server();
  wrong.wrongSession();
  await assert.rejects(new QuestScanTransfer("session-1",token,wrong.request as typeof fetch).pair(),reject("conflict"));
  const closed = server();
  closed.close();
  await assert.rejects(new QuestScanTransfer("session-1",token,closed.request as typeof fetch).pair(),reject("closed"));
  const mock = server();
  const client = new QuestScanTransfer("session-1",token,mock.request as typeof fetch);
  mock.interruptChunk();
  await assert.rejects(client.upload(capture,()=>{}),reject("network"));
  await assert.rejects(client.upload({...capture,map:map.replace("xx","yy")},()=>{}),reject("conflict"));
  assert.equal(mock.getCommits(),0);
});

test("commit acknowledgement requires staged map identity and a complete chunk sequence", async () => {
  for (const kind of ["map", "sequence"] as const) {
    const mock = server();
    mock.invalidateAck(kind);
    const client = new QuestScanTransfer("session-1",token,mock.request as typeof fetch);
    await assert.rejects(client.upload(capture,()=>{}), reject("conflict"));
    assert.equal(mock.getCommits(),1);
    await assert.rejects(client.upload(capture,()=>{}), reject("conflict"));
    assert.equal(mock.getCommits(),1);
  }
});

test("lost and emulated headset poses omit coordinates and preserve a separate frame and monotonic clock", () => {
  assert.equal(poseProgress(null,"local-test",2).pose.tracking,"lost");
  const pose = {emulatedPosition:true,transform:{position:{x:1,y:2,z:3},orientation:{x:0,y:0,z:0,w:1}}} as XRViewerPose;
  assert.deepEqual(poseProgress(pose,"local-test",2).pose,{kind:"headset",tracking:"unknown"});
});
