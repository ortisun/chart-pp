import { describe, expect, test } from "vitest";
import type { Story } from "@lonely-chart/contracts";
import { movieSamples, webm } from "../src/movie.ts";

function story(...durations: number[]): Story {
  return { id: "tour", scenes: durations.map((durationMs,i) => ({
    id: String(i), durationMs, next: i+1<durations.length ? [String(i+1)] : [], choices: [], checkpoints: [], steps: [],
  })) } as Story;
}

describe("a silent movie of a story", () => {
  test("samples every 40 milliseconds and follows the first choice including its final state", () => {
    const tour=story(80,120,95);
    tour.scenes[0]!.next = ["2", "1"];
    const samples = [...movieSamples(tour)];
    expect(samples.map(s => [s.timestamp,s.position.path,s.position.timeMs])).toEqual([
      [0,["0"],0],[40000,["0"],40],[80000,["0","2"],0],
      [120000,["0","2"],40],[160000,["0","2"],95],
    ]);
    expect([...movieSamples(tour)]).toEqual(samples);
  });
  test("holds a zero-length scene for a frame and refuses cycles, missing targets and excessive length", () => {
    expect([...movieSamples(story(0))]).toHaveLength(1);
    const loop = story(10);
    loop.scenes[0]!.next = ["0"];
    expect(()=>[...movieSamples(loop)]).toThrow(/cycle/);
    loop.scenes[0]!.next = ["missing"];
    expect(()=>[...movieSamples(loop)]).toThrow(/missing/);
    expect(()=>[...movieSamples(story(600001))]).toThrow(/10 minutes/);
  });
  test("writes an EBML header and one WebM cluster per keyframe", async () => {
    const file=webm([true,false,true].map((key,i)=>({time:i*40,key,bytes:new Uint8Array([1,2,3])})));
    expect(file.type).toBe("video/webm");
    const bytes=new Uint8Array(await file.arrayBuffer());
    expect([...bytes.slice(0,4)]).toEqual([0x1a,0x45,0xdf,0xa3]);
    expect(Buffer.from(bytes).toString("hex").split("1f43b675")).toHaveLength(3);
    expect(()=>webm([])).toThrow(/no frames/);
  });
});
