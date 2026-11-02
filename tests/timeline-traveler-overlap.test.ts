import {describe,expect,it} from "vitest";
import {shouldOccludeTimeMachine} from "@/lib/timeline-traveler-overlap";
const rect=(x:number,y:number,width:number,height:number)=>({left:x,top:y,right:x+width,bottom:y+height,width,height});
const machine=rect(100,100,400,140);
describe("traveler overlap hysteresis",()=>{
 it("ignores a missing display area",()=>{
  expect(shouldOccludeTimeMachine(rect(200,120,0,0),machine,true)).toBe(false);
  expect(shouldOccludeTimeMachine(rect(200,120,96,96),rect(100,100,0,0),true)).toBe(false);
 });
 it("ignores edge contact, shallow intersections and small corners",()=>{
  for(const car of [rect(4,120,96,96),rect(10,120,96,96),rect(20,20,96,96)]) expect(shouldOccludeTimeMachine(car,machine,false)).toBe(false);
 });
 it("hides for substantial overlap",()=>{
  expect(shouldOccludeTimeMachine(rect(70,120,96,96),machine,false)).toBe(true);
  expect(shouldOccludeTimeMachine(rect(200,120,96,96),machine,false)).toBe(true);
 });
 it("retains the hidden state at the entry boundary",()=>{
  const boundary=rect(10,120,96,96);
  expect(shouldOccludeTimeMachine(boundary,machine,false)).toBe(false);
  expect(shouldOccludeTimeMachine(boundary,machine,true)).toBe(true);
 });
 it("stays hidden after departing below or sideways",()=>{
  expect(shouldOccludeTimeMachine(rect(512,120,96,96),machine,true)).toBe(true);
  expect(shouldOccludeTimeMachine(rect(200,252,96,96),machine,true)).toBe(true);
 });
 it("restores only above the button with a 12px gap",()=>{
  expect(shouldOccludeTimeMachine(rect(200,-8,96,96),machine,true)).toBe(false);
  expect(shouldOccludeTimeMachine(rect(200,-7,96,96),machine,true)).toBe(true);
 });
 it("hides after a fast scroll skips the button",()=>{
  expect(shouldOccludeTimeMachine(rect(200,400,96,96),machine,false)).toBe(true);
 });
 it("keeps the entry hidden until the car returns above it",()=>{
  let hidden=false;
  const states=[-20,30,120,240,300,240,120,30,-20].map(y=>(hidden=shouldOccludeTimeMachine(rect(200,y,96,96),machine,hidden)));
  expect(states).toEqual([false,true,true,true,true,true,true,true,false]);
 });
});
