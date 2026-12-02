const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const moduleCache = new Map();

function loadCommonJs(absPath) {
  const abs = absPath.endsWith('.js') ? absPath : `${absPath}.js`;
  if (moduleCache.has(abs)) return moduleCache.get(abs).exports;
  const src = fs.readFileSync(abs, 'utf8');
  const mod = { exports: {} };
  moduleCache.set(abs, mod);
  const req = (spec) => {
    if (spec.startsWith('.')) {
      return loadCommonJs(path.resolve(path.dirname(abs), spec));
    }
    return require(spec);
  };
  new Function('module', 'exports', 'require', '__dirname', '__filename', src)(
    mod,
    mod.exports,
    req,
    path.dirname(abs),
    abs
  );
  return mod.exports;
}

const { CanopyMixin } = loadCommonJs(path.join(ROOT, 'miniprogram/utils/engine-3d-canopy.js'));
const { MeshBuilder, LineBuilder } = loadCommonJs(path.join(ROOT, 'miniprogram/utils/engine-3d-mesh-builder.js'));
const { VENUES } = loadCommonJs(path.join(ROOT, 'miniprogram/data/venues.js'));

const baseVenue = JSON.parse(JSON.stringify(VENUES[0]));
function makeHost(venue) {
  return Object.assign({
    venue,
    viewMode: 'sports',
    tierColorOverrides: {},
    buildFullRingAngles(steps) {
      const a = [];
      for (let i = 0; i <= steps; i++) a.push((i / steps) * 360);
      return a;
    },
    isLightsOffScene() { return false; }
  }, CanopyMixin);
}

// 1. Enclosed dome ('enclosed' via structureType)
const enclosedVenue = JSON.parse(JSON.stringify(baseVenue));
enclosedVenue.roof = Object.assign({}, enclosedVenue.roof || {}, {
  enabled: true,
  structureType: 'enclosed',
  outerOverhangM: 4,
  connectToStand: false
});
const hEnc = makeHost(enclosedVenue);
const shadowEnc = hEnc.getCanopyShadowParams();
assert.strictEqual(shadowEnc.enabled, true);
assert.deepStrictEqual(shadowEnc.innerHalf, [0, 0]);
const s1 = new MeshBuilder(), a1 = new MeshBuilder(), sc1 = new MeshBuilder();
hEnc.buildStadiumCanopyRim(s1, a1, sc1);
assert(s1.positions.length > 0, 'enclosed dome generates solid mesh');
for (let i = 0; i < s1.positions.length; i++) {
  assert(Number.isFinite(s1.positions[i]), 'all vertices must be finite');
}

// 2. connectToStand adds curtain wall + horizontal eaves soffit
const connVenue = JSON.parse(JSON.stringify(enclosedVenue));
connVenue.roof.connectToStand = true;
const hConn = makeHost(connVenue);
const s2 = new MeshBuilder(), a2 = new MeshBuilder(), sc2 = new MeshBuilder();
hConn.buildStadiumCanopyRim(s2, a2, sc2);
assert(s2.positions.length > s1.positions.length, 'connectToStand adds curtain wall and eaves soffit');

// 3. Deleted segments also omit curtain wall and eaves soffit in deleted region
const delVenue = JSON.parse(JSON.stringify(connVenue));
delVenue.roof.segmentCount = 16;
delVenue.roof.deletedSegments = [0, 1];
const hDel = makeHost(delVenue);
const s3 = new MeshBuilder(), a3 = new MeshBuilder(), sc3 = new MeshBuilder();
hDel.buildStadiumCanopyRim(s3, a3, sc3);
assert(s3.positions.length < s2.positions.length, 'deleted roof segments also omit curtain wall');

// 4. Bird outline for enclosed dome
const bA = new MeshBuilder();
const wireLines = [];
const bW = {
  addLine(p1, p2, col) {
    wireLines.push({ p1, p2, col });
  }
};
hEnc.buildStadiumCanopyBirdOutline(bA, bW);
assert(wireLines.length > 0 && bA.positions.length > 0, 'bird outline generates mesh and wireframes');

console.log('ALL ENCLOSED & CONNECT_TO_STAND CHECKS PASSED!', {
  enclosedVerts: s1.positions.length / 3,
  connectedVerts: s2.positions.length / 3,
  deletedSegVerts: s3.positions.length / 3
});
