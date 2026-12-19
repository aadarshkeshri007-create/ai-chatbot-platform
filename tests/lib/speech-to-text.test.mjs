import assert from "node:assert/strict";
import test from "node:test";
import {
  extractRecognitionTranscript,
  getSpeechRecognitionConstructor,
  mapSpeechErrorToMessage,
  mergeSpeechTranscript,
} from "../../lib/speech-to-text.ts";

test("getSpeechRecognitionConstructor handles SSR, insecure contexts, and prefixed APIs", () => {
  class MockRecognition {}
  assert.equal(getSpeechRecognitionConstructor(undefined), null);
  assert.equal(getSpeechRecognitionConstructor({}), null);
  assert.equal(
    getSpeechRecognitionConstructor({ SpeechRecognition: MockRecognition, isSecureContext: false }),
    null,
  );
  assert.equal(
    getSpeechRecognitionConstructor({ webkitSpeechRecognition: MockRecognition, isSecureContext: true }),
    MockRecognition,
  );
  assert.equal(
    getSpeechRecognitionConstructor({ SpeechRecognition: MockRecognition, isSecureContext: true }),
    MockRecognition,
  );
});

test("extractRecognitionTranscript separates final and interim results cleanly", () => {
  const event = {
    results: {
      length: 3,
      0: { isFinal: true, length: 1, 0: { transcript: "Can I return " } },
      1: { isFinal: true, length: 1, 0: { transcript: "a purifier " } },
      2: { isFinal: false, length: 1, 0: { transcript: "I already tried" } },
    },
  };
  assert.deepEqual(extractRecognitionTranscript(event), {
    finalText: "Can I return a purifier",
    interimText: "I already tried",
    combined: "Can I return a purifier I already tried",
  });
});

test("mergeSpeechTranscript appends with clean spacing and clamps to maxLength", () => {
  assert.equal(mergeSpeechTranscript("", "Hello world", 100), "Hello world");
  assert.equal(mergeSpeechTranscript("Hi,", "  can you   help?  ", 100), "Hi, can you help?");
  assert.equal(mergeSpeechTranscript("Existing", "", 100), "Existing");
  assert.equal(mergeSpeechTranscript("12345", "67890", 8), "12345 67");
});

test("mapSpeechErrorToMessage maps standard errors and suppresses aborted", () => {
  assert.equal(mapSpeechErrorToMessage("aborted"), null);
  assert.match(mapSpeechErrorToMessage("not-allowed") ?? "", /Microphone access was blocked/);
  assert.match(mapSpeechErrorToMessage("service-not-allowed") ?? "", /Microphone access was blocked/);
  assert.match(mapSpeechErrorToMessage("audio-capture") ?? "", /No microphone was found/);
  assert.match(mapSpeechErrorToMessage("no-speech") ?? "", /No speech was detected/);
  assert.match(mapSpeechErrorToMessage("network") ?? "", /couldn’t connect/);
  assert.match(mapSpeechErrorToMessage("unknown-code") ?? "", /couldn’t start/);
});
