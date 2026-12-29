// These are the host's choices. The SDK owns the player's camera, rig, controls and gear.
function bellMallet(sdk) {
  return sdk.primary(({box,merge}) => {
    const handle = box({w:0.06,h:0.84,d:0.06,color:"#723a22",offset:{y:0.24}});
    const head = box({w:0.48,h:0.24,d:0.22,color:"#306158",offset:{y:0.58}});
    const collar = side => box({w:0.055,h:0.25,d:0.23,color:"#ffd47b",offset:{x:side*0.17,y:0.58}});
    return {geometry:merge(handle,head,collar(-1),collar(1)),rest:{x:0,y:0,z:0.28},swing:"back"};
  });
}
