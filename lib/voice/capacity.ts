export const VOICE_MIN_CAPACITY = 2;
export const VOICE_MAX_CAPACITY = 12;
export function validVoiceCapacity(value:number) {
  return Number.isInteger(value) && value>=VOICE_MIN_CAPACITY && value<=VOICE_MAX_CAPACITY;
}
