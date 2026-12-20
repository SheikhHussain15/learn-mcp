/**
 * One embedding model for documents, product descriptions and questions.
 * If two sides use different models, the vectors are not comparable and search
 * results look random, even when both models return the same number of numbers.
 */
export const EMBEDDING_MODEL = "@cf/baai/bge-m3";
export const EMBEDDING_DIMENSIONS = 1024;

/** A structural type so this module does not depend on generated binding types. */
export type AiLike = {
  run(model: string, inputs: { text: string[] }): Promise<unknown>;
};

export type Embedder = (texts: string[]) => Promise<number[][]>;

function assertVectors(value: unknown, expected: number): number[][] {
  if (!Array.isArray(value) || value.length !== expected) {
    throw new Error(
      `Workers AI returned ${Array.isArray(value) ? value.length : "no"} embeddings for ${expected} text(s).`,
    );
  }
  return value.map((vector, index) => {
    if (
      !Array.isArray(vector) ||
      vector.length !== EMBEDDING_DIMENSIONS ||
      vector.some((number) => typeof number !== "number" || !Number.isFinite(number))
    ) {
      throw new Error(
        `Embedding ${index} must contain exactly ${EMBEDDING_DIMENSIONS} finite numbers.`,
      );
    }
    return vector as number[];
  });
}

/** The real embedder, used by the Worker and by the measured evaluation. */
export function workersAiEmbedder(ai: AiLike): Embedder {
  return async (texts) => {
    if (texts.length === 0) return [];
    const response = await ai.run(EMBEDDING_MODEL, { text: texts });
    // bge-m3 on Workers AI answers with { data: number[][] } inside its result.
    const data = (response as { data?: unknown })?.data;
    return assertVectors(data, texts.length);
  };
}

/**
 * A deterministic embedder for unit tests and CI. It hashes each word into one
 * of 1,024 buckets and normalises the result, so identical words point in the
 * same direction and no network or Cloudflare login is needed. It is only a
 * stand-in: the measured evaluation must run with the real bge-m3 model.
 */
export function deterministicEmbedder(): Embedder {
  return async (texts) => texts.map(deterministicVector);
}

function deterministicVector(text: string): number[] {
  const vector: number[] = Array.from({ length: EMBEDDING_DIMENSIONS }, (): number => 0);
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  for (const word of words) {
    let hash = 2166136261; // FNV-1a: stable across machines and runs.
    for (let index = 0; index < word.length; index += 1) {
      hash ^= word.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    const bucket = (hash >>> 0) % EMBEDDING_DIMENSIONS;
    vector[bucket] += (hash & 0x100) === 0 ? 1 : -1;
  }
  // A vector of all zeros has no direction, so give unknown text a fixed one.
  // Count instead of `every`: TypeScript infers a type guard from
  // `value === 0`, which would narrow the array to `0[]` and refuse the write.
  const nonZeroCount = vector.filter((value) => value !== 0).length;
  if (nonZeroCount === 0) vector[0] = 1;
  const length = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  return vector.map((value) => value / length);
}

/**
 * Select the embedder from configuration: "test" for unit tests and CI,
 * "workers-ai" (the default) for the running server and the measured eval.
 */
export function embedderFor(provider: string | undefined, ai?: AiLike): Embedder {
  if (provider === "test") return deterministicEmbedder();
  if (provider !== undefined && provider !== "workers-ai") {
    throw new Error(`Unknown embedding provider: ${provider}`);
  }
  if (!ai) throw new Error("The Workers AI binding is not configured.");
  return workersAiEmbedder(ai);
}
