import { describe, expect, it } from "vitest";
import {
  deterministicEmbedder,
  EMBEDDING_DIMENSIONS,
  EMBEDDING_MODEL,
  embedderFor,
  workersAiEmbedder,
  type AiLike,
} from "../src/embeddings";

function fakeAi(vectors: number[][]): { ai: AiLike; calls: Array<{ model: string; text: string[] }> } {
  const calls: Array<{ model: string; text: string[] }> = [];
  const ai: AiLike = {
    async run(model, inputs) {
      calls.push({ model, text: inputs.text });
      return { data: vectors };
    },
  };
  return { ai, calls };
}

function vectorOf(length: number): number[] {
  return new Array<number>(length).fill(0.1);
}

describe("embeddings", () => {
  it("gives every text exactly 1,024 numbers with the test embedder", async () => {
    const vectors = await deterministicEmbedder()(["discount rules", "return policy"]);
    expect(vectors).toHaveLength(2);
    for (const vector of vectors) expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it("is stable for the same text and different for different text", async () => {
    const embed = deterministicEmbedder();
    const [first] = await embed(["what is the discount limit?"]);
    const [again] = await embed(["what is the discount limit?"]);
    const [other] = await embed(["how do returns work?"]);
    expect(first).toEqual(again);
    expect(first).not.toEqual(other);
  });

  it("calls bge-m3 with the same text the caller supplied", async () => {
    const { ai, calls } = fakeAi([vectorOf(EMBEDDING_DIMENSIONS)]);
    await workersAiEmbedder(ai)(["cold storage"]);
    expect(calls).toEqual([{ model: EMBEDDING_MODEL, text: ["cold storage"] }]);
  });

  it("fails loudly when the model returns the wrong number of dimensions", async () => {
    const { ai } = fakeAi([vectorOf(768)]);
    await expect(workersAiEmbedder(ai)(["a question"])).rejects.toThrow(
      /exactly 1024 finite numbers/,
    );
  });

  it("selects the test embedder by provider and refuses a missing binding", async () => {
    expect(await embedderFor("test")(["hello"])).toHaveLength(1);
    expect(() => embedderFor("workers-ai")).toThrow(/not configured/);
    expect(() => embedderFor("something-else")).toThrow(/Unknown embedding provider/);
  });
});
