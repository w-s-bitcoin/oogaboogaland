// Shared by the chamber and the room. Feet, yaw, gear, OBL's visualState
// and, only when driving a companion, the five values from petControl.
const landVisualLow = [-157,-157,-314,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,-50,-100,0,-157,0];
const landVisualHigh = [157,157,314,16383,240,1200,560,440,320,1240,100,750,1300,280,2000,31,31,2628,50,100,1,157,100];
const landByte = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
// A release assigns meanings to numeric slots. No arbitrary payload, target,
// player identity or writable world snapshot crosses from the frame.
export function validLandAction(a) {
  if (!a || !landByte(a.key,15)) return false;
  return a.action === "pulse" ? landByte(a.value,100) && Object.keys(a).length === 3 :
    a.action === "activate" && Object.keys(a).length === 2;
}
function landPosition(a, offset) {
  for (let i = offset; i < offset + 3; i++) if (!Number.isFinite(a[i]) || Math.abs(a[i]) > 10000) return false;
  return Number.isFinite(a[offset+3]) && Math.abs(a[offset+3]) <= 3.142;
}
export function validLandPose(a) {
  if (!Array.isArray(a) || (a.length !== 31 && a.length !== 36) || !landPosition(a, 0) ||
      !landByte(a[4],7) || !landByte(a[5],255) || !landByte(a[6],255) || !landByte(a[7],100)) return false;
  for (let i = 0; i < landVisualHigh.length; i++) {
    const n = a[i+8];
    if (!Number.isInteger(n) || n < landVisualLow[i] || n > landVisualHigh[i]) return false;
  }
  return a.length === 31 || (landPosition(a,31) && Number.isFinite(a[35]) && Math.abs(a[35]) <= 3.142);
}
