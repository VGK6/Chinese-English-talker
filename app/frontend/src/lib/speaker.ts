/** S1 发音：Web Speech API（用户已批准；F03 接入 edge-tts 后统一替换） */

const voicesCache: SpeechSynthesisVoice[] = [];
let initialized = false;

export function speechSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

function loadVoices(): void {
  if (!speechSupported()) return;
  const english = window.speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
  if (english.length > 0) {
    voicesCache.splice(0, voicesCache.length, ...english);
  }
}

export function initSpeech(): void {
  if (initialized || !speechSupported()) return;
  initialized = true;
  loadVoices();
  window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
}

export function englishVoiceReady(): boolean {
  return voicesCache.length > 0;
}

/** 播放单词发音；返回是否成功发起（不支持/无英文语音 → false，供 UI 置灰提示） */
export function speak(word: string, rate = 1): boolean {
  if (!speechSupported()) return false;
  const utterance = new SpeechSynthesisUtterance(word);
  if (voicesCache.length > 0) {
    utterance.voice = voicesCache[0];
    utterance.lang = voicesCache[0].lang;
  } else {
    utterance.lang = "en-US";
  }
  utterance.rate = rate;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
  return true;
}

/** 收藏夹"全部播放"：顺序朗读（间隔 900ms，可被取消） */
export function speakSequential(words: string[], rate = 1): void {
  if (!speechSupported()) return;
  window.speechSynthesis.cancel();
  words.forEach((word, index) => {
    window.setTimeout(() => speak(word, rate), index * 900);
  });
}

export function stopSpeaking(): void {
  if (speechSupported()) window.speechSynthesis.cancel();
}
