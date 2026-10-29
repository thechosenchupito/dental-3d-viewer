import { ImporterStl } from '../engine/import/importerstl.js';
import { RGBColor } from '../engine/model/color.js';

import * as THREE from 'three';

// Virtual orthodontic model bases, as in the plaster study models: the outer gum of a scanned arch is cut away and
// the arch is placed on a standard base. The base files share one coordinate system (mm): x across the arch, y vertical
// (the upper base above the lower one, its flat face towards the teeth at the minimum y), z from the back edge
// (z = 0) to the front tip.
export const upperBaseUrl = 'assets/dental/MAX.stl';

// the cut is this far (mm) beyond the gum margin of the teeth, so a strip of gum stays on the base
const baseCutOffset = 2.0;
// minimum distance (mm) between the kept part of the scan and the sides of the base
const baseMargin = 2.0;
// plaster color, so the base stands out from the scan
const baseColor = new RGBColor (232, 206, 170);

// Loads a base file and calls onReady with the base model (null when the file can not be loaded).
export function LoadDentalBase (url, onReady)
{
    fetch (url).then ((response) => {
        if (!response.ok) {
            throw new Error (response.statusText);
        }
        return response.arrayBuffer ();
    }).then ((content) => {
        let importer = new ImporterStl ();
        let baseModel = null;
        importer.Import ('base.stl', 'stl', content, {
            getDefaultLineMaterialColor : () => new RGBColor (0, 0, 0),
            getDefaultMaterialColor : () => new RGBColor (200, 200, 200),
            getFileBuffer : () => null,
            onSuccess : () => {
                baseModel = importer.GetModel ();
            },
            onError : () => {},
            onComplete : () => {}
        });
        onReady (baseModel);
    }).catch (() => {
        onReady (null);
    });
}

// Convex outline of the points (x, z) in counterclockwise order (monotone chain).
function GetConvexHull (points)
{
    let sorted = points.slice ().sort ((a, b) => a[0] - b[0] || a[1] - b[1]);
    let cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    let lower = [];
    for (let point of sorted) {
        while (lower.length >= 2 && cross (lower[lower.length - 2], lower[lower.length - 1], point) <= 0.0) {
            lower.pop ();
        }
        lower.push (point);
    }
    let upper = [];
    for (let point of sorted.reverse ()) {
        while (upper.length >= 2 && cross (upper[upper.length - 2], upper[upper.length - 1], point) <= 0.0) {
            upper.pop ();
        }
        upper.push (point);
    }
    return lower.slice (0, -1).concat (upper.slice (0, -1));
}

// Is the point (x, z) inside the convex counterclockwise polygon?
function IsInsideConvex (polygon, point)
{
    for (let i = 0; i < polygon.length; i++) {
        let a = polygon[i];
        let b = polygon[(i + 1) % polygon.length];
        if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) < 0.0) {
            return false;
        }
    }
    return true;
}

// Builds the base of an upper arch like the virtual bases of 3Shape Ortho Analyzer (ABO max):
// - the scan is cut on the gum a bit beyond the gum margin of the teeth: the outer (vestibular) gum beyond the cut
//   is removed, while the palate is kept up to the line of the last teeth (it is inside the outline of the teeth);
// - the base outline is scaled across and along the arch to enclose the whole kept scan with a margin, centered on
//   the midline with the front tip towards the incisors;
// - the face of the base towards the teeth lies at the cut height around the teeth, and it has a hole where the
//   palate is, closed by walls up to the far face of the base.
// arch is the result of DetectArchOrientation (model coordinates). Returns the base object (model coordinates) and
// IsKept, telling if a model point stays visible after the cut; null when the base can not be built.
export function CreateArchBase (model, arch, baseModel)
{
    let toVector = (coord) => new THREE.Vector3 (coord.x, coord.y, coord.z);
    let occlusal = toVector (arch.occlusal).normalize ();
    // the base thickness grows towards the roots, its front tip points to the incisors
    let rootward = occlusal.clone ().negate ();
    let front = toVector (arch.front).addScaledVector (occlusal, -toVector (arch.front).dot (occlusal)).normalize ();
    let side = new THREE.Vector3 ().crossVectors (rootward, front);
    let axisSide = toVector (arch.axisPoint).dot (side);
    let cutHeight = arch.gumHeight + baseCutOffset;
    // plan coordinates: x across the arch from the midline, z along it
    let ToPlan = (point) => [point.dot (side) - axisSide, point.dot (front)];
    let FromPlan = (x, z, height) => {
        return new THREE.Vector3 ().addScaledVector (side, axisSide + x).addScaledVector (rootward, height).addScaledVector (front, z);
    };

    // the palate lies inside the outline of the teeth, the vestibular gum outside of it
    let palate = GetConvexHull (arch.toothCenters.map ((center) => ToPlan (toVector (center))));
    if (palate.length < 3) {
        return null;
    }
    let IsKept = (point) => {
        let vector = toVector (point);
        return vector.dot (rootward) <= cutHeight || IsInsideConvex (palate, ToPlan (vector));
    };

    // the kept part of the scan seen from above, and its farthest point from the chewing surfaces
    let footprint = [];
    let topHeight = cutHeight;
    model.EnumerateVertices ((vertex) => {
        if (IsKept (vertex)) {
            let point = toVector (vertex);
            footprint.push (ToPlan (point));
            topHeight = Math.max (topHeight, point.dot (rootward));
        }
    });

    // base outline seen from above, centered on its symmetry plane, and the outward normals of its sides
    let baseMin = new THREE.Vector3 (Infinity, Infinity, Infinity);
    let baseMax = new THREE.Vector3 (-Infinity, -Infinity, -Infinity);
    let baseOutline = [];
    baseModel.EnumerateVertices ((vertex) => {
        baseMin.min (toVector (vertex));
        baseMax.max (toVector (vertex));
        baseOutline.push ([vertex.x, vertex.z]);
    });
    let baseCenterX = 0.5 * (baseMin.x + baseMax.x);
    let hull = GetConvexHull (baseOutline.map (([x, z]) => [x - baseCenterX, z]));
    let center = hull.reduce ((sum, point) => [sum[0] + point[0] / hull.length, sum[1] + point[1] / hull.length], [0.0, 0.0]);
    let sides = hull.map ((a, index) => {
        let b = hull[(index + 1) % hull.length];
        let length = Math.hypot (b[0] - a[0], b[1] - a[1]);
        let normal = [(b[1] - a[1]) / length, -(b[0] - a[0]) / length];
        return { normal, distance : normal[0] * (a[0] - center[0]) + normal[1] * (a[1] - center[1]) };
    });

    // fit: the outline is scaled around its center, which slides along the midline; for every position the scale is
    // the smallest that keeps the footprint inside the outline with the margin, and the smallest of them wins
    let minFront = footprint.reduce ((min, point) => Math.min (min, point[1]), Infinity);
    let maxFront = footprint.reduce ((max, point) => Math.max (max, point[1]), -Infinity);
    let samples = footprint.filter ((_, index) => index % Math.max (1, Math.floor (footprint.length / 3000)) === 0);
    let fit = { scale : Infinity, centerFront : 0.5 * (minFront + maxFront) };
    for (let centerFront = minFront; centerFront <= maxFront; centerFront += 0.25) {
        let scale = 0.0;
        for (let [x, z] of samples) {
            for (let baseSide of sides) {
                let distance = baseSide.normal[0] * (x - center[0]) + baseSide.normal[1] * (z - centerFront);
                scale = Math.max (scale, (distance + baseMargin) / baseSide.distance);
            }
        }
        if (scale < fit.scale) {
            fit = { scale, centerFront };
        }
    }

    // the base is at least as thick as the base file, and thick enough to contain the kept palate
    let thickness = Math.max (baseMax.y - baseMin.y, topHeight - cutHeight + baseMargin);
    // base file coordinates -> model coordinates
    let ToModel = (vertex) => {
        return FromPlan (
            center[0] + fit.scale * (vertex.x - baseCenterX - center[0]),
            fit.centerFront + fit.scale * (vertex.z - center[1]),
            cutHeight + thickness * (vertex.y - baseMin.y) / (baseMax.y - baseMin.y)
        );
    };

    let positions = [];
    let AddTriangle = (a, b, c) => {
        for (let point of [a, b, c]) {
            positions.push (point.x, point.y, point.z);
        }
    };
    // sides and far face of the base file; its face towards the teeth is replaced below
    baseModel.EnumerateTriangleVertices ((v0, v1, v2) => {
        let isTeethFace = [v0, v1, v2].every ((vertex) => vertex.y - baseMin.y < 1.0e-3);
        if (!isTeethFace) {
            AddTriangle (ToModel (v0), ToModel (v1), ToModel (v2));
        }
    });
    // face towards the teeth at the cut height, with the hole of the palate
    let outline = hull.map (([x, z]) => {
        let [planX, planZ] = ToPlan (ToModel ({ x : x + baseCenterX, y : baseMin.y, z : z }));
        return new THREE.Vector2 (planX, planZ);
    });
    let hole = palate.map (([x, z]) => new THREE.Vector2 (x, z));
    let faceVertices = outline.concat (hole);
    for (let triangle of THREE.ShapeUtils.triangulateShape (outline, [hole])) {
        let [a, b, c] = triangle.map ((index) => FromPlan (faceVertices[index].x, faceVertices[index].y, cutHeight));
        AddTriangle (a, b, c);
    }
    // walls of the hole, from the cut height to the far face
    for (let i = 0; i < palate.length; i++) {
        let a = palate[i];
        let b = palate[(i + 1) % palate.length];
        let a0 = FromPlan (a[0], a[1], cutHeight);
        let b0 = FromPlan (b[0], b[1], cutHeight);
        let a1 = FromPlan (a[0], a[1], cutHeight + thickness);
        let b1 = FromPlan (b[0], b[1], cutHeight + thickness);
        AddTriangle (a0, b0, b1);
        AddTriangle (a0, b1, a1);
    }

    let geometry = new THREE.BufferGeometry ();
    geometry.setAttribute ('position', new THREE.Float32BufferAttribute (positions, 3));
    geometry.computeVertexNormals ();
    let material = new THREE.MeshPhongMaterial ({
        color : new THREE.Color (baseColor.r / 255.0, baseColor.g / 255.0, baseColor.b / 255.0),
        side : THREE.DoubleSide
    });
    let baseObject = new THREE.Object3D ();
    baseObject.add (new THREE.Mesh (geometry, material));
    return { object : baseObject, IsKept : IsKept };
}
