const METHOD = "unicode-density-v1"
const IMAGE_TOKENS = 1024

function units(text) {
  let count = 0
  for (const char of text) {
    const code = char.codePointAt(0)
    // Four ASCII characters or one BMP non-ASCII character per token;
    // astral characters reserve two tokens. This is not a model tokenizer.
    count += code <= 0x7f ? 1 : code <= 0xffff ? 4 : 8
  }
  return count
}

// A single execute reports uncached input and cache reads separately.
export function reportedUsage(raw) {
  if (!raw) return null
  const { inputTokens, cachedInputTokens = 0, outputTokens } = raw
  const counts = [inputTokens, cachedInputTokens, outputTokens]
  if (!counts.every(count => Number.isSafeInteger(count) && count >= 0)) return null
  return { input: inputTokens + cachedInputTokens, cached: cachedInputTokens, output: outputTokens }
}

export function createUsageMeter(messages, tools, instructions, images = new Map()) {
  let input = 0, cached = 0, output = 0
  let complete = true, reported = false
  let textUnits = 0, reasoningUnits = 0
  return {
    execute(counts) {
      // A partial sum would undercount a request with internal corrections.
      if (!counts) { complete = false; return }
      reported = true
      input += counts.input
      cached += counts.cached
      output += counts.output
    },
    text(value) { textUnits += units(value) },
    reasoning(value) { reasoningUnits += units(value) },
    tool(call) { textUnits += units(JSON.stringify({ name: call.name, arguments: call.input })) },
    value() {
      if (complete && reported && Number.isSafeInteger(input + output)) {
        return {
          prompt_tokens: input,
          completion_tokens: output,
          total_tokens: input + output,
          prompt_tokens_details: { cached_tokens: cached },
          comate_usage: { source: "upstream", scope: "comate-cloud" },
        }
      }
      const transcript = messages.map(message => JSON.stringify(message)).join("\n")
      const imageCount = [...images.values()].reduce((sum, list) => sum + list.length, 0)
      const prompt = Math.ceil(units(instructions + "\n\nConversation transcript:\n" + transcript + "\n" + JSON.stringify(tools)) / 4) + imageCount * IMAGE_TOKENS
      const reasoning = Math.ceil(reasoningUnits / 4)
      const completion = Math.ceil(textUnits / 4) + reasoning
      return {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: prompt + completion,
        completion_tokens_details: { reasoning_tokens: reasoning },
        comate_usage: { source: "estimated", method: METHOD, scope: "client-visible-context", image_tokens: imageCount * IMAGE_TOKENS },
      }
    },
  }
}
