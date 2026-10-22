import { recordingBase64 } from "./assets/voice-data.js";
import { recordingBase64 as newRecordingBase64 } from "./assets/voice-short-ff3188fa93da.js";
import { recordingBase64 as recording1020Base64 } from "./assets/voice-10-20-a9a0e600f082.js";
import { recordingBase64 as recording1020SecondBase64 } from "./assets/voice-10-20-1-5f2ea72514fe.js";
import { recordingBase64 as recording1022Base64 } from "./assets/voice-10-22-97a95577.js";

// Add user-provided clips here. Each clip keeps its own audio-data module.
// `short` is the label used by the fixed-voice picker on the page.
export const recordings = [
  { id: "original", name: "我下了我受不了了", short: "我受不了", base64: recordingBase64 },
  { id: "short-audio-ce3b0d489a62", name: "朝天门", short: "朝天门", base64: newRecordingBase64 },
  { id: "audio-10-20-3d255edf0104", name: "昂波里波波", short: "昂波里波波", base64: recording1020Base64 },
  { id: "audio-10-20-1-6e24851d7062", name: "酒吧喽", short: "酒吧喽", base64: recording1020SecondBase64 },
  { id: "audio-10-22-97a95577", name: "跟他谈恋爱", short: "跟他谈恋爱", base64: recording1022Base64 },
];
