import { recordingBase64 } from "./assets/voice-data.js";
import { recordingBase64 as newRecordingBase64 } from "./assets/voice-short-ff3188fa93da.js";
import { recordingBase64 as recording1020Base64 } from "./assets/voice-10-20-a9a0e600f082.js";
import { recordingBase64 as recording1020SecondBase64 } from "./assets/voice-10-20-1-5f2ea72514fe.js";
import { recordingBase64 as recording1022Base64 } from "./assets/voice-10-22-97a95577.js";

// Add user-provided clips here. Each clip keeps its own audio-data module.
// `short` is the label used by the fixed-voice picker on the page.
// `captions` contains the user-provided phrases, in playback order.
export const recordings = [
  { id: "original", name: "我下了我受不了了", short: "我受不了", captions: ["我下了", "我受不了了", "我已经很难受了", "我难受", "我不想播了"], base64: recordingBase64 },
  { id: "short-audio-ce3b0d489a62", name: "朝天门", short: "朝天门", captions: ["太狂咯", "I got ring", "下游戏"], base64: newRecordingBase64 },
  { id: "audio-10-20-3d255edf0104", name: "昂波里啵啵", short: "昂波里啵啵", captions: ["昂波里啵啵"], base64: recording1020Base64 },
  { id: "audio-10-20-1-6e24851d7062", name: "酒吧喽", short: "酒吧喽", captions: ["酒吧喽", "酒吧见咯", "酒吧来逮我哦"], base64: recording1020SecondBase64 },
  { id: "audio-10-22-97a95577", name: "跟他谈恋爱", short: "跟他谈恋爱", captions: ["苏哥苏神", "跟他谈恋爱", "我要她"], base64: recording1022Base64 },
];
