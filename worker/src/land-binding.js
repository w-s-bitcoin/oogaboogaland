// Land ids are lowercase DNS labels. A fixed name keeps the operator policy
// and the socket namespace stable when the installed package changes.
export const roomBinding = id => "LAND_" + id.replaceAll("-", "_").toUpperCase() + "_ROOM";
export const releaseDigest = row => {
  const hash = row.file?.slice(-69,-5);
  return /^[a-f0-9]{64}$/.test(hash) && row.file === "land-" + row.id + "-" + hash + ".html" ? hash : null;
};
