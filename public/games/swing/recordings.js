import { recordingBase64 } from "./assets/voice-data.js";
import { recordingBase64 as newRecordingBase64 } from "./assets/voice-short-ff3188fa93da.js";
import { recordingBase64 as recording1020Base64 } from "./assets/voice-10-20-a9a0e600f082.js";
import { recordingBase64 as recording1020SecondBase64 } from "./assets/voice-10-20-1-5f2ea72514fe.js";

// Add user-provided clips here. Each clip keeps its own audio-data module.
// `short` is the label used by the fixed-voice picker on the page.
export const recordings = [
  { id: "original", name: "原版人声", short: "原版", base64: recordingBase64 },
  { id: "short-audio-ce3b0d489a62", name: "新增人声（短版）", short: "短版", base64: newRecordingBase64 },
  { id: "audio-10-20-3d255edf0104", name: "10.20 人声", short: "10.20", base64: recording1020Base64 },
  { id: "audio-10-20-1-6e24851d7062", name: "10月20日（1）人声", short: "10月20日", base64: recording1020SecondBase64 },
];
