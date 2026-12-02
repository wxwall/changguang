/**
 * 3D Stadium Canopy Rim Builder Mixin
 */
const {
  DEG2RAD,
  evalInfieldPerimeterAndNormal,
  evalTierPoint,
  isConcentricMorphTier,
  getTierRowsAtAngleFloat
} = require('./schema-geometry');
const { parseHexRgb } = require('./seat-colors');

class CanopyMixinHolder {
  _createCanopyContext() {
    const roof = this.venue && this.venue.roof;
    if (roof && roof.enabled === false) return null;

    const summary = this.venue.engineeringSummary || {};
    const maxElev = (summary.maxBowlElevationM || 30) + 3.5;
    const tiers = this.venue.standTiers || [];
    const lastTierIdx = tiers.length - 1;
    if (lastTierIdx < 0) return null;

    const lastTier = tiers[lastTierIdx];
    const isMorphedLast = isConcentricMorphTier(lastTier);

    const parseFiniteNum = (v) => {
      if (v === null || v === undefined || v === '' || typeof v === 'boolean') return NaN;
      const n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    };

    const rawSegCount = parseFiniteNum(roof && roof.segmentCount);
    const segmentCount = (Number.isFinite(rawSegCount) && rawSegCount > 0)
      ? Math.max(1, Math.round(rawSegCount))
      : 32;
    const deletedSegmentSet = new Set();
    if (roof && Array.isArray(roof.deletedSegments)) {
      roof.deletedSegments.forEach((rawIdx) => {
        const idx = parseFiniteNum(rawIdx);
        if (Number.isFinite(idx)) {
          const normIdx = ((Math.round(idx) % segmentCount) + segmentCount) % segmentCount;
          deletedSegmentSet.add(normIdx);
        }
      });
    }

    const openRanges = [];
    if (roof && Array.isArray(roof.openAngleRanges)) {
      roof.openAngleRanges.forEach((entry) => {
        let s = NaN;
        let e = NaN;
        if (Array.isArray(entry) && entry.length >= 2) {
          s = parseFiniteNum(entry[0]);
          e = parseFiniteNum(entry[1]);
        } else if (entry && typeof entry === 'object') {
          s = parseFiniteNum(entry.startDeg !== undefined ? entry.startDeg : (entry.start !== undefined ? entry.start : entry.from));
          e = parseFiniteNum(entry.endDeg !== undefined ? entry.endDeg : (entry.end !== undefined ? entry.end : entry.to));
        }
        if (!Number.isFinite(s) || !Number.isFinite(e)) return;
        const span = e - s;
        if (Math.abs(span) < 1e-4) return;
        if (Math.abs(span) >= 360 - 1e-4) {
          openRanges.push([0, 360]);
          return;
        }
        const ns = ((s % 360) + 360) % 360;
        const ne = ((e % 360) + 360) % 360;
        if (ns < ne) {
          openRanges.push([ns, ne]);
        } else {
          openRanges.push([ns, 360]);
          openRanges.push([0, ne]);
        }
      });
    }

    const isAngleDeleted = (deg) => {
      const d = ((deg % 360) + 360) % 360;
      if (deletedSegmentSet.size > 0) {
        const segIdx = Math.floor((d / 360) * segmentCount) % segmentCount;
        if (deletedSegmentSet.has(segIdx)) return true;
      }
      for (let r = 0; r < openRanges.length; r++) {
        if (d >= openRanges[r][0] && d < openRanges[r][1]) return true;
      }
      return false;
    };

    const baseRingAngles = this.buildFullRingAngles(180);
    const extraCutAngles = [];
    deletedSegmentSet.forEach((segIdx) => {
      extraCutAngles.push((segIdx / segmentCount) * 360);
      extraCutAngles.push(((segIdx + 1) / segmentCount) * 360);
    });
    openRanges.forEach(([s, e]) => {
      extraCutAngles.push(s, e);
    });
    let ringAngles = baseRingAngles;
    if (extraCutAngles.length > 0) {
      const merged = baseRingAngles.concat(extraCutAngles)
        .filter(a => Number.isFinite(a) && a >= 0 && a <= 360)
        .sort((a, b) => a - b);
      ringAngles = [];
      merged.forEach((a) => {
        if (ringAngles.length === 0 || a - ringAngles[ringAngles.length - 1] > 1e-4) {
          ringAngles.push(a);
        }
      });
      if (ringAngles[ringAngles.length - 1] < 359.9999) ringAngles.push(360);
    }

    const overrides = this.tierColorOverrides || {};
    const roofHex = overrides.roof || (roof && roof.color) || '#1E293B';
    const roofRgb = parseHexRgb(roofHex) || { r: 30, g: 41, b: 59 };
    const rr = roofRgb.r / 255;
    const rg = roofRgb.g / 255;
    const rb = roofRgb.b / 255;

    const facade = this.venue && this.venue.facade;
    const wallHex = overrides.wall || (facade && facade.wallColor) || '#CBD5E1';
    const wallRgb = parseHexRgb(wallHex) || { r: 203, g: 213, b: 225 };
    const wr = wallRgb.r / 255;
    const wg = wallRgb.g / 255;
    const wb = wallRgb.b / 255;

    const roofStructureType = (roof && (roof.structureType || roof.type)) || '';
    const isEnclosed = roofStructureType === 'enclosed';
    const connectToStand = Boolean(roof && roof.connectToStand);

    const clearance = (roof && roof.clearanceHeightM !== undefined) ? Number(roof.clearanceHeightM) : 3.5;
    const thickness = (roof && roof.trussDepthM !== undefined)
      ? Math.max(0.4, Number(roof.trussDepthM))
      : 1.6;
    const outerOverhang = (roof && roof.outerOverhangM !== undefined) ? Number(roof.outerOverhangM) : 5;
    const hasCoveragePct = Boolean(roof && roof.innerCoveragePct !== undefined);
    const innerCoveragePct = hasCoveragePct ? Math.max(5, Math.min(100, Number(roof.innerCoveragePct))) : null;
    const slopeAngleDeg = (roof && roof.slopeAngleDeg !== undefined) ? Number(roof.slopeAngleDeg) : 3;
    const slopeTan = Math.tan(slopeAngleDeg * DEG2RAD);
    const trussRibCount = (roof && roof.trussRibCount) ? Math.max(4, Math.round(Number(roof.trussRibCount))) : 32;

    const infield = this.venue.infield || { length: 105, width: 68, cornerRadius: 15, shape: 'rounded-rect' };
    const infLen = infield.length || 105;
    const infWid = infield.width || 68;
    const infRad = infield.cornerRadius || 15;
    const infShape = infield.shape || 'rounded-rect';

    const lastRows = lastTier.defaultRows || 22;
    const lastPitch = lastTier.defaultRowPitch || 0.85;
    const lastSlope = lastTier.defaultSlopeDeg || 24;
    const lastRiserH = lastTier.defaultRiserHeight || (lastPitch * Math.tan(lastSlope * DEG2RAD));
    const flatTopBowl = (lastTier.baseElevation || 14) + Math.max(0, lastRows - 1) * lastRiserH;

    let enclosedApexYBot = null;
    if (isEnclosed) {
      let maxYBot = -Infinity;
      let outRSum = 0;
      const sampleDegs = [0, 45, 90, 135, 180, 225, 270, 315];
      for (let i = 0; i < sampleDegs.length; i++) {
        const deg = sampleDegs[i];
        const pt = evalTierPoint(this.venue, lastTierIdx, deg, 1);
        outRSum += Math.hypot(pt.outX, pt.outZ);
        let yb;
        if (isMorphedLast) {
          const rFloat = getTierRowsAtAngleFloat(this.venue, lastTierIdx, lastTier, null, deg);
          yb = (lastTier.baseElevation || 14) + Math.max(0, rFloat - 1) * lastRiserH + clearance;
        } else {
          yb = roof ? (flatTopBowl + clearance) : Math.max(maxElev, flatTopBowl + 3.5);
        }
        if (yb > maxYBot) maxYBot = yb;
      }
      const avgOutR = outRSum / sampleDegs.length;
      const crownRise = Math.max(2.0, (avgOutR + outerOverhang) * Math.max(0.03, slopeTan));
      enclosedApexYBot = maxYBot + crownRise;
    }

    const evalRoofCrossSection = (deg) => {
      const pt = evalTierPoint(this.venue, lastTierIdx, deg, 1);
      const rLen = Math.hypot(pt.outX, pt.outZ) || 1;
      const nx = isMorphedLast ? (pt.outX / rLen) : pt.nx;
      const nz = isMorphedLast ? (pt.outZ / rLen) : pt.nz;

      let standTopY;
      let yBot;
      if (isMorphedLast) {
        const rFloat = getTierRowsAtAngleFloat(this.venue, lastTierIdx, lastTier, null, deg);
        standTopY = (lastTier.baseElevation || 14) + Math.max(0, rFloat - 1) * lastRiserH;
        yBot = standTopY + clearance;
      } else {
        standTopY = flatTopBowl;
        yBot = roof ? (flatTopBowl + clearance) : Math.max(maxElev, flatTopBowl + 3.5);
      }

      let xIn;
      let zIn;
      if (isEnclosed) {
        xIn = 0;
        zIn = 0;
      } else if (hasCoveragePct) {
        const infPt = evalInfieldPerimeterAndNormal(deg, infLen, infWid, infRad, infShape);
        const pct = innerCoveragePct / 100;
        xIn = pt.outX + (infPt.x - pt.outX) * pct;
        zIn = pt.outZ + (infPt.z - pt.outZ) * pct;
      } else if (isMorphedLast) {
        const infPt = evalInfieldPerimeterAndNormal(deg, infLen, infWid, infRad, infShape);
        xIn = infPt.x;
        zIn = infPt.z;
      } else {
        xIn = pt.outX - nx * 14;
        zIn = pt.outZ - nz * 14;
      }

      const inReach = Math.hypot(pt.outX - xIn, pt.outZ - zIn);
      const xOut = pt.outX + nx * outerOverhang;
      const zOut = pt.outZ + nz * outerOverhang;
      const rise = isEnclosed
        ? (enclosedApexYBot - yBot)
        : (hasCoveragePct ? (inReach + outerOverhang) * slopeTan : 0.8);
      const totalRun = inReach + Math.max(0, outerOverhang);
      const roofBotAtStandY = (totalRun > 1e-4 && outerOverhang > 0)
        ? yBot + rise * (outerOverhang / totalRun)
        : yBot;

      return {
        pt, nx, nz, xIn, zIn, xOut, zOut, standTopY, yBot, yTop: yBot + thickness, rise, roofBotAtStandY
      };
    };

    return {
      roof, ringAngles, isAngleDeleted, evalRoofCrossSection,
      rr, rg, rb, wr, wg, wb, outerOverhang, trussRibCount, infLen, infWid,
      isEnclosed, connectToStand
    };
  }

  getCanopyShadowParams() {
    const ctx = this._createCanopyContext();
    if (!ctx) return { enabled: false };
    const { isAngleDeleted, evalRoofCrossSection, infLen, infWid, isEnclosed } = ctx;
    const infield = (this.venue && this.venue.infield) || {};
    const infShape = infield.shape || 'rounded-rect';
    const infRad = Number.isFinite(Number(infield.cornerRadius)) ? Number(infield.cornerRadius) : 12;

    let inHalfX = 0;
    let inHalfZ = 0;
    let outHalfX = 0;
    let outHalfZ = 0;
    let ySum = 0;
    let activeSamples = 0;
    const sampleAngles = [0, 90, 180, 270];
    for (let i = 0; i < sampleAngles.length; i++) {
      const deg = sampleAngles[i];
      if (isAngleDeleted(deg)) continue;
      const c = evalRoofCrossSection(deg);
      inHalfX = Math.max(inHalfX, Math.abs(c.xIn));
      inHalfZ = Math.max(inHalfZ, Math.abs(c.zIn));
      outHalfX = Math.max(outHalfX, Math.abs(c.xOut));
      outHalfZ = Math.max(outHalfZ, Math.abs(c.zOut));
      ySum += c.yBot + c.rise * 0.45;
      activeSamples++;
    }
    if (activeSamples === 0 || outHalfX <= 1 || outHalfZ <= 1) {
      return { enabled: false };
    }
    const baseHalfX = Math.max(1, infLen * 0.5);
    const scale = inHalfX / baseHalfX;
    let cornerR = isEnclosed
      ? 0
      : (infShape === 'ellipse' || infShape === 'circle'
        ? Math.min(inHalfX, inHalfZ)
        : Math.max(4, Math.min(Math.min(inHalfX, inHalfZ), infRad * scale)));
    if (!Number.isFinite(cornerR)) cornerR = 12;

    return {
      enabled: true,
      canopyY: ySum / activeSamples,
      innerHalf: isEnclosed ? [0, 0] : [inHalfX, inHalfZ],
      outerHalf: [outHalfX, outHalfZ],
      cornerR
    };
  }

  buildStadiumCanopyBirdOutline(alpha, wire) {
    const ctx = this._createCanopyContext();
    if (!ctx) return;
    const { ringAngles, isAngleDeleted, evalRoofCrossSection, rr, rg, rb, isEnclosed } = ctx;

    // Very faint translucent tint so stands & infield remain 100% clearly visible
    const ghostCol = [
      Math.min(1.0, rr * 1.15 + 0.12),
      Math.min(1.0, rg * 1.15 + 0.14),
      Math.min(1.0, rb * 1.15 + 0.16),
      0.08
    ];
    const lineCol = [
      Math.min(1.0, rr * 0.9 + 0.32),
      Math.min(1.0, rg * 0.9 + 0.36),
      Math.min(1.0, rb * 0.9 + 0.42),
      0.85
    ];

    const hasWire = Boolean(wire && typeof wire.addLine === 'function');
    const arcs = [];
    let currentArc = null;

    for (let i = 0; i < ringAngles.length - 1; i++) {
      const deg1 = ringAngles[i];
      const deg2 = ringAngles[i + 1];
      if (deg2 - deg1 < 1e-5) continue;
      if (isAngleDeleted((deg1 + deg2) * 0.5)) continue;

      const c1 = evalRoofCrossSection(deg1);
      const c2 = evalRoofCrossSection(deg2);
      const in1 = { x: c1.xIn, y: c1.yTop + c1.rise, z: c1.zIn };
      const out1 = { x: c1.xOut, y: c1.yTop, z: c1.zOut };
      const in2 = { x: c2.xIn, y: c2.yTop + c2.rise, z: c2.zIn };
      const out2 = { x: c2.xOut, y: c2.yTop, z: c2.zOut };

      if (alpha) {
        alpha.addQuad(in1, out1, out2, in2, ghostCol, { x: 0, y: 1, z: 0 });
      }
      if (hasWire) {
        if (!isEnclosed) {
          wire.addLine(in1, in2, lineCol);
        }
        wire.addLine(out1, out2, lineCol);

        const outerLen = Math.hypot(c2.xOut - c1.xOut, c2.zOut - c1.zOut);
        if (!currentArc || Math.abs(deg1 - currentArc.endDeg) > 1e-4) {
          currentArc = {
            startDeg: deg1,
            endDeg: deg2,
            closed: false,
            totalOuterLen: 0,
            segments: []
          };
          arcs.push(currentArc);
        }
        currentArc.segments.push({
          deg1,
          deg2,
          cumStart: currentArc.totalOuterLen,
          cumEnd: currentArc.totalOuterLen + outerLen
        });
        currentArc.totalOuterLen += outerLen;
        currentArc.endDeg = deg2;
      }
    }

    if (!hasWire || arcs.length === 0) return;

    // Merge wrap-around arc across 360 -> 0 so seam spacing is seamless
    if (arcs.length === 1 && Math.abs(arcs[0].startDeg) < 1e-4 && Math.abs(arcs[0].endDeg - 360) < 1e-4) {
      arcs[0].closed = true;
    } else if (
      arcs.length > 1
      && Math.abs(arcs[0].startDeg) < 1e-4
      && Math.abs(arcs[arcs.length - 1].endDeg - 360) < 1e-4
    ) {
      const firstArc = arcs.shift();
      const lastArc = arcs[arcs.length - 1];
      const offset = lastArc.totalOuterLen;
      for (let j = 0; j < firstArc.segments.length; j++) {
        const seg = firstArc.segments[j];
        lastArc.segments.push({
          deg1: seg.deg1,
          deg2: seg.deg2,
          cumStart: seg.cumStart + offset,
          cumEnd: seg.cumEnd + offset
        });
      }
      lastArc.totalOuterLen += firstArc.totalOuterLen;
      lastArc.endDeg = firstArc.endDeg;
    }

    // Space radial ribs by equal arc length along the outer perimeter (~5.2m step, ~72-96 ribs on full stadium)
    const stepOutTarget = 5.2;
    for (let a = 0; a < arcs.length; a++) {
      const arc = arcs[a];
      const segs = arc.segments;
      if (segs.length === 0 || arc.totalOuterLen < 1e-4) continue;

      const count = Math.max(1, Math.round(arc.totalOuterLen / stepOutTarget));
      const stepOut = arc.totalOuterLen / count;
      const sampleEnd = arc.closed ? count - 1 : count;
      let segIdx = 0;

      for (let s = 0; s <= sampleEnd; s++) {
        const d = s * stepOut;
        while (segIdx < segs.length - 1 && d > segs[segIdx].cumEnd + 1e-9) {
          segIdx++;
        }
        const seg = segs[segIdx];
        const segLen = seg.cumEnd - seg.cumStart;
        const t = segLen > 1e-9 ? Math.max(0, Math.min(1, (d - seg.cumStart) / segLen)) : 0;
        const deg = seg.deg1 + (seg.deg2 - seg.deg1) * t;
        const c = evalRoofCrossSection(deg);
        const inPt = { x: c.xIn, y: c.yTop + c.rise, z: c.zIn };
        const outPt = { x: c.xOut, y: c.yTop, z: c.zOut };
        wire.addLine(inPt, outPt, lineCol);
      }
    }
  }

  buildStadiumCanopyRim(solid, alpha, screens) {
    const ctx = this._createCanopyContext();
    if (!ctx) return;
    const {
      roof, ringAngles, isAngleDeleted, evalRoofCrossSection,
      rr, rg, rb, wr, wg, wb, outerOverhang, trussRibCount, infLen, infWid,
      isEnclosed, connectToStand
    } = ctx;

    const isTranslucent = Boolean(roof && roof.translucent && alpha);
    const roofOpacity = (roof && roof.opacity !== undefined)
      ? Math.max(0.15, Math.min(1.0, Number(roof.opacity)))
      : 1.0;
    const memAlpha = isTranslucent ? roofOpacity : 1.0;
    const memBuilder = isTranslucent ? alpha : solid;

    const topCol = [rr, rg, rb, memAlpha];
    const soffitCol = [rr * 0.72, rg * 0.72, rb * 0.72, memAlpha];
    const fasciaCol = [Math.min(1.0, rr * 1.25), Math.min(1.0, rg * 1.25), Math.min(1.0, rb * 1.25), 1.0];
    const curtainOuterCol = [wr, wg, wb, 1.0];
    const curtainInnerCol = [wr * 0.82, wg * 0.82, wb * 0.82, 1.0];
    const eavesSoffitCol = [rr * 0.78, rg * 0.78, rb * 0.78, 1.0];

    const floodRgb = parseHexRgb((roof && roof.floodlightColor) || '#ffffff') || { r: 255, g: 255, b: 255 };
    const lightStripCol = [
      Math.max(0.5, floodRgb.r / 255),
      Math.max(0.5, floodRgb.g / 255),
      Math.max(0.5, floodRgb.b / 255),
      1.0
    ];

    const trussRgb = parseHexRgb((roof && roof.trussColor) || '#94a3b8') || { r: 148, g: 163, b: 184 };
    const trussCol = [trussRgb.r / 255, trussRgb.g / 255, trussRgb.b / 255, 1.0];
    const supportColumns = Boolean(roof && roof.supportColumns);
    const showFloodlights = roof ? (roof.showFloodlights !== false) : true;
    const showSuspendedRingScreen = Boolean(roof && roof.showSuspendedRingScreen);

    let innerSoffitSum = 0;
    let innerSoffitCount = 0;
    let minInnerR = Infinity;

    for (let i = 0; i < ringAngles.length - 1; i++) {
      const deg1 = ringAngles[i];
      const deg2 = ringAngles[i + 1];
      if (deg2 - deg1 < 1e-5) continue;
      if (isAngleDeleted((deg1 + deg2) * 0.5)) {
        continue;
      }

      const c1 = evalRoofCrossSection(deg1);
      const c2 = evalRoofCrossSection(deg2);
      innerSoffitSum += (c1.yBot + c1.rise);
      innerSoffitCount++;
      const rIn1 = Math.hypot(c1.xIn, c1.zIn);
      if (rIn1 < minInnerR) minInnerR = rIn1;

      // Top canopy surface
      memBuilder.addQuad(
        { x: c1.xIn, y: c1.yTop + c1.rise, z: c1.zIn },
        { x: c1.xOut, y: c1.yTop, z: c1.zOut },
        { x: c2.xOut, y: c2.yTop, z: c2.zOut },
        { x: c2.xIn, y: c2.yTop + c2.rise, z: c2.zIn },
        topCol,
        { x: 0, y: 1, z: 0 }
      );

      // Bottom soffit surface
      memBuilder.addQuad(
        { x: c1.xOut, y: c1.yBot, z: c1.zOut },
        { x: c1.xIn, y: c1.yBot + c1.rise, z: c1.zIn },
        { x: c2.xIn, y: c2.yBot + c2.rise, z: c2.zIn },
        { x: c2.xOut, y: c2.yBot, z: c2.zOut },
        soffitCol,
        { x: 0, y: -1, z: 0 }
      );

      // Inner tension-ring fascia (omit on enclosed dome with no atrium opening)
      if (!isEnclosed) {
        solid.addQuad(
          { x: c1.xIn, y: c1.yBot + c1.rise, z: c1.zIn },
          { x: c1.xIn, y: c1.yTop + c1.rise, z: c1.zIn },
          { x: c2.xIn, y: c2.yTop + c2.rise, z: c2.zIn },
          { x: c2.xIn, y: c2.yBot + c2.rise, z: c2.zIn },
          fasciaCol
        );
      }

      // Outer eaves fascia
      solid.addQuad(
        { x: c1.xOut, y: c1.yBot, z: c1.zOut },
        { x: c2.xOut, y: c2.yBot, z: c2.zOut },
        { x: c2.xOut, y: c2.yTop, z: c2.zOut },
        { x: c1.xOut, y: c1.yTop, z: c1.zOut },
        fasciaCol
      );

      // Connect roof underside to top stand outer edge (curtain wall + horizontal eaves soffit)
      if (connectToStand) {
        const wallThick = 0.45;
        const in1X = c1.pt.outX - c1.nx * wallThick;
        const in1Z = c1.pt.outZ - c1.nz * wallThick;
        const in2X = c2.pt.outX - c2.nx * wallThick;
        const in2Z = c2.pt.outZ - c2.nz * wallThick;

        const w1BotOut = { x: c1.pt.outX, y: c1.standTopY, z: c1.pt.outZ };
        const w2BotOut = { x: c2.pt.outX, y: c2.standTopY, z: c2.pt.outZ };
        const w1TopOut = { x: c1.pt.outX, y: c1.yBot, z: c1.pt.outZ };
        const w2TopOut = { x: c2.pt.outX, y: c2.yBot, z: c2.pt.outZ };

        const w1BotIn = { x: in1X, y: c1.standTopY, z: in1Z };
        const w2BotIn = { x: in2X, y: c2.standTopY, z: in2Z };
        const w1TopIn = { x: in1X, y: c1.roofBotAtStandY, z: in1Z };
        const w2TopIn = { x: in2X, y: c2.roofBotAtStandY, z: in2Z };

        // Exterior curtain wall face (outward normal)
        solid.addQuad(w1BotOut, w1TopOut, w2TopOut, w2BotOut, curtainOuterCol);
        // Interior curtain wall face (offset inward by wallThick to prevent z-fighting)
        solid.addQuad(w2BotIn, w2TopIn, w1TopIn, w1BotIn, curtainInnerCol);

        // Horizontal soffit under outer overhang (offset -0.08m below sloped roof soffit to prevent z-fighting)
        if (outerOverhang > 0.05) {
          const soffit1Y = c1.yBot - 0.08;
          const soffit2Y = c2.yBot - 0.08;
          solid.addQuad(
            { x: c1.xOut, y: soffit1Y, z: c1.zOut },
            { x: c1.pt.outX, y: soffit1Y, z: c1.pt.outZ },
            { x: c2.pt.outX, y: soffit2Y, z: c2.pt.outZ },
            { x: c2.xOut, y: soffit2Y, z: c2.zOut },
            eavesSoffitCol,
            { x: 0, y: -1, z: 0 }
          );
        }
      }

      // Radial end-cap at start of kept wing if previous angle is deleted
      if (isAngleDeleted(deg1 - 5e-5)) {
        solid.addQuad(
          { x: c1.xOut, y: c1.yBot, z: c1.zOut },
          { x: c1.xIn, y: c1.yBot + c1.rise, z: c1.zIn },
          { x: c1.xIn, y: c1.yTop + c1.rise, z: c1.zIn },
          { x: c1.xOut, y: c1.yTop, z: c1.zOut },
          fasciaCol
        );
      }

      // Radial end-cap at end of kept wing if next angle is deleted
      if (isAngleDeleted(deg2 + 5e-5)) {
        solid.addQuad(
          { x: c2.xIn, y: c2.yBot + c2.rise, z: c2.zIn },
          { x: c2.xOut, y: c2.yBot, z: c2.zOut },
          { x: c2.xOut, y: c2.yTop, z: c2.zOut },
          { x: c2.xIn, y: c2.yTop + c2.rise, z: c2.zIn },
          fasciaCol
        );
      }

      if (showFloodlights && i % 4 === 0) {
        const tLight = isEnclosed ? 0.45 : 1.0;
        const mx1 = c1.xOut + (c1.xIn - c1.xOut) * tLight;
        const mz1 = c1.zOut + (c1.zIn - c1.zOut) * tLight;
        const mx2 = c2.xOut + (c2.xIn - c2.xOut) * tLight;
        const mz2 = c2.zOut + (c2.zIn - c2.zOut) * tLight;
        const mx = (mx1 + mx2) * 0.5;
        const mz = (mz1 + mz2) * 0.5;
        const my = (c1.yBot + c1.rise * tLight + c2.yBot + c2.rise * tLight) * 0.5 - 0.35;
        const rotL = Math.atan2(-(mz2 - mz1), mx2 - mx1);
        const isOff = this.isLightsOffScene && this.isLightsOffScene();
        const floodOn = !isOff || this.viewMode !== 'concert';
        const target = (floodOn && screens) ? screens : solid;
        const col = floodOn ? lightStripCol : [0.06, 0.07, 0.09, 1.0];
        target.addBox(mx, my, mz, 2.4, 0.65, 0.75, col, rotL);
      }
    }

    // Center-hung suspended ring giant screen (sized to infield & hung below inner soffit)
    if (showSuspendedRingScreen && innerSoffitCount > 0) {
      const isOff = this.isLightsOffScene && this.isLightsOffScene();
      const screenTarget = (!isOff && screens) ? screens : solid;
      const avgInnerSoffitY = innerSoffitSum / innerSoffitCount;
      const rawRingR = Math.max(4.5, Math.min(14.0, Math.min(infLen, infWid) * 0.16));
      const maxSafeR = Number.isFinite(minInnerR) ? Math.max(2.5, minInnerR * 0.65) : rawRingR;
      const ringR = Math.min(rawRingR, maxSafeR);
      const ringInnerR = Math.max(1.5, ringR - 0.45);
      const ringH = Math.max(2.2, Math.min(5.5, ringR * 0.52));
      const ringTopY = Math.max(ringH + 6.0, avgInnerSoffitY - 1.5);
      const ringBotY = ringTopY - ringH;
      const frameCol = [0.08, 0.10, 0.15, 1.0];
      const screenCol = isOff ? [0.03, 0.04, 0.06, 1.0] : [0.12, 0.55, 0.95, 1.0];
      const segs = 32;

      for (let s = 0; s < segs; s++) {
        const a1 = (s / segs) * Math.PI * 2;
        const a2 = ((s + 1) / segs) * Math.PI * 2;
        const cos1 = Math.cos(a1), sin1 = Math.sin(a1);
        const cos2 = Math.cos(a2), sin2 = Math.sin(a2);

        const ox1 = cos1 * ringR, oz1 = sin1 * ringR;
        const ox2 = cos2 * ringR, oz2 = sin2 * ringR;
        const ix1 = cos1 * ringInnerR, iz1 = sin1 * ringInnerR;
        const ix2 = cos2 * ringInnerR, iz2 = sin2 * ringInnerR;

        // Outer self-luminous ring screen face
        screenTarget.addQuad(
          { x: ox1, y: ringBotY, z: oz1 },
          { x: ox1, y: ringTopY, z: oz1 },
          { x: ox2, y: ringTopY, z: oz2 },
          { x: ox2, y: ringBotY, z: oz2 },
          screenCol
        );
        // Inner dark structural backing
        solid.addQuad(
          { x: ix2, y: ringBotY, z: iz2 },
          { x: ix2, y: ringTopY, z: iz2 },
          { x: ix1, y: ringTopY, z: iz1 },
          { x: ix1, y: ringBotY, z: iz1 },
          frameCol
        );
        // Top & bottom dark trim caps
        solid.addQuad(
          { x: ix1, y: ringTopY, z: iz1 },
          { x: ox1, y: ringTopY, z: oz1 },
          { x: ox2, y: ringTopY, z: oz2 },
          { x: ix2, y: ringTopY, z: iz2 },
          frameCol,
          { x: 0, y: 1, z: 0 }
        );
        solid.addQuad(
          { x: ox1, y: ringBotY, z: oz1 },
          { x: ix1, y: ringBotY, z: iz1 },
          { x: ix2, y: ringBotY, z: iz2 },
          { x: ox2, y: ringBotY, z: oz2 },
          frameCol,
          { x: 0, y: -1, z: 0 }
        );
      }
    }

    // Perimeter support columns
    if (supportColumns) {
      for (let k = 0; k < trussRibCount; k++) {
        const deg = (k / trussRibCount) * 360;
        if (isAngleDeleted(deg - 5e-5) && isAngleDeleted(deg + 5e-5)) continue;
        const c = evalRoofCrossSection(deg);

        const colX = c.pt.outX + c.nx * Math.max(0.8, Math.min(outerOverhang * 0.6, 2.2));
        const colZ = c.pt.outZ + c.nz * Math.max(0.8, Math.min(outerOverhang * 0.6, 2.2));
        const colTopY = c.yBot + 0.15;
        const colBotY = -0.60;
        const colH = Math.max(1, colTopY - colBotY);
        solid.addBox(colX, colBotY + colH * 0.5, colZ, 0.75, colH, 0.75, trussCol, 0);
      }
    }
  }
}
const CanopyMixin = {};
Object.getOwnPropertyNames(CanopyMixinHolder.prototype).forEach(k => {
  if (k !== 'constructor') CanopyMixin[k] = CanopyMixinHolder.prototype[k];
});
module.exports = { CanopyMixin };

