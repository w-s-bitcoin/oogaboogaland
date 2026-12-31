// Land ids are lowercase DNS labels. A fixed name keeps the operator policy
// and the socket namespace stable when the installed package changes.
export const roomBinding = id => "LAND_" + id.replaceAll("-", "_").toUpperCase() + "_ROOM";
export const releaseDigest = row => {
  const hash = row.file?.slice(-69,-5);
  return /^[a-f0-9]{64}$/.test(hash) && row.file === "land-" + row.id + "-" + hash + ".html" ? hash : null;
};

// The site and Worker must agree on the consent text and grants even when
// an operator changes them without changing the frame bytes. Never publish
// the private catalog, its account index or a builder's review record.
export function landPlayer(row) {
  const { id, slug, name, description, repository, commit, origin, file, primaryCombat, bodies, duels } = row;
  return { id, slug: slug || id, name, description, repository, sourcePath: "/tree/" + commit, origin, file,
    primaryCombat, managed: row.managed === true, rooms: row.rooms === true, voice: row.voice === true,
    shell: row.shell === true, stream: row.stream === true,
    bodies: bodies && { oldest: bodies.oldest, newest: bodies.newest, older: bodies.older, newer: bodies.newer },
    duels: duels && { name: duels.name, x: duels.x, z: duels.z, floor: duels.floor } };
}
export const playerPolicy = row => JSON.stringify([row.reviewId, row.roster, landPlayer(row)]);
