import { DetectCusps } from '../engine/model/cuspdetection.js';
import { SegmentTeeth } from '../engine/model/toothsegmentation.js';
import { GetBoundingBox } from '../engine/model/modelutils.js';
import { GetWeldedMesh } from '../engine/model/weldedmesh.js';
import { Model } from '../engine/model/model.js';
import { Mesh } from '../engine/model/mesh.js';
import { Triangle } from '../engine/model/triangle.js';
import { Coord3D, DotVector3D, CoordDistance3D } from '../engine/geometry/coord3d.js';

import { dentalGridRects, dentalGridWidth, dentalGridHeight } from './dentalgrid.js';

import * as THREE from 'three';

const maxCuspCount = 6;

// Principal axis of the tooth (power iteration on the covariance), oriented like the reference direction.
// Falls back to the reference when the principal axis is far from it (e.g. wide molar crowns).
function GetToothAxis (tooth, reference)
{
    let { vertices } = GetWeldedMesh (tooth);
    if (vertices.length < 3) {
        return reference;
    }
    let center = new Coord3D (0.0, 0.0, 0.0);
    for (let v of vertices) {
        center.x += v.x / vertices.length;
        center.y += v.y / vertices.length;
        center.z += v.z / vertices.length;
    }
    let cov = [0, 0, 0, 0, 0, 0];
    for (let v of vertices) {
        let x = v.x - center.x, y = v.y - center.y, z = v.z - center.z;
        cov[0] += x * x; cov[1] += x * y; cov[2] += x * z;
        cov[3] += y * y; cov[4] += y * z; cov[5] += z * z;
    }
    let axis = reference.Clone ();
    for (let i = 0; i < 30; i++) {
        let next = new Coord3D (
            cov[0] * axis.x + cov[1] * axis.y + cov[2] * axis.z,
            cov[1] * axis.x + cov[3] * axis.y + cov[4] * axis.z,
            cov[2] * axis.x + cov[4] * axis.y + cov[5] * axis.z
        );
        if (next.Length () === 0.0) {
            return reference;
        }
        axis = next.Normalize ();
    }
    let dot = DotVector3D (axis, reference);
    if (Math.abs (dot) < Math.cos (Math.PI / 6.0)) {
        return reference;
    }
    return dot < 0.0 ? new Coord3D (-axis.x, -axis.y, -axis.z) : axis;
}

// Gum, bone and base fragments are much bigger or smaller than the teeth: keep segments with a typical tooth size.
function GetToothLikeSegments (segments)
{
    if (segments.length < 4) {
        return segments;
    }
    let sizes = segments.map ((segment) => {
        let box = GetBoundingBox (segment);
        return CoordDistance3D (box.GetMin (), box.GetMax ());
    });
    let median = Array.from (sizes).sort ((a, b) => a - b)[Math.floor (sizes.length / 2)];
    let sized = segments.filter ((_, index) => sizes[index] >= 0.4 * median && sizes[index] <= 2.5 * median);
    // teeth sit in an arch: drop fragments that are not close to at least two other segments
    let centers = sized.map ((segment) => {
        let box = GetBoundingBox (segment);
        return new Coord3D ((box.GetMin ().x + box.GetMax ().x) / 2.0, (box.GetMin ().y + box.GetMax ().y) / 2.0, (box.GetMin ().z + box.GetMax ().z) / 2.0);
    });
    return sized.filter ((_, index) => {
        let near = centers.filter ((center, other) => other !== index && CoordDistance3D (center, centers[index]) <= 2.0 * median);
        return near.length >= 2;
    });
}

// The gum segment (the biggest one, not a tooth) may contain teeth fused with it. Its cusps are kept only when they
// lie at the crown height reached by the cusps of the separated teeth, so palate and gum peaks are discarded.
function GetGumCusps (segments, teeth, toothCusps, directions)
{
    // without reference teeth there is no crown height to compare with
    if (teeth.length === 0 || toothCusps.length === 0) {
        return [];
    }
    // size of a segment: diagonal of its bounding box
    let diagonal = (segment) => {
        let box = GetBoundingBox (segment);
        return CoordDistance3D (box.GetMin (), box.GetMax ());
    };
    // the gum is the biggest segment that was not accepted as a tooth
    let gum = null;
    for (let segment of segments) {
        if (!teeth.includes (segment) && (gum === null || diagonal (segment) > diagonal (gum))) {
            gum = segment;
        }
    }
    if (gum === null) {
        return [];
    }
    // median tooth size: used as a length unit for the tolerances below
    let sizes = teeth.map (diagonal).sort ((a, b) => a - b);
    let median = sizes[Math.floor (sizes.length / 2)];
    // tooth centers, used to assign each recovered cusp to an arch
    let centers = teeth.map ((tooth) => {
        let box = GetBoundingBox (tooth);
        return new Coord3D ((box.GetMin ().x + box.GetMax ().x) / 2.0, (box.GetMin ().y + box.GetMax ().y) / 2.0, (box.GetMin ().z + box.GetMax ().z) / 2.0);
    });
    let result = [];
    for (let direction of new Set (directions)) {
        // highest cusp of the separated teeth of this arch along its occlusal direction
        let tip = Math.max (...toothCusps.filter ((cusp) => cusp.direction === direction).map ((cusp) => DotVector3D (cusp.position, direction)));
        let cusps = DetectCusps (gum, {
            upDirection : direction,
            minRelativeProminence : 0.03,
            minRelativeDistance : 0.15,
            minRelativeHeight : 0.5,
            maxCount : maxCuspCount * 4
        });
        for (let cusp of cusps) {
            // too low compared to the real teeth: palate or gum peak, not a cusp
            if (DotVector3D (cusp.position, direction) < tip - 0.15 * median) {
                continue;
            }
            // each cusp belongs to the arch of the nearest tooth
            let nearest = 0;
            for (let i = 1; i < centers.length; i++) {
                if (CoordDistance3D (centers[i], cusp.position) < CoordDistance3D (centers[nearest], cusp.position)) {
                    nearest = i;
                }
            }
            // the gum holds both arches: keep only the cusps of the arch being processed
            if (directions[nearest] === direction) {
                result.push ({ position : cusp.position, direction : direction });
            }
        }
    }
    return result;
}

// With both arches visible the lower teeth chew upwards and the upper ones downwards: the arches are split at the
// biggest gap of the tooth heights along the up direction. Returns null when there is a single arch.
function FindArchSplit (teeth, up)
{
    if (teeth.length < 4) {
        return null;
    }
    let heights = teeth.map ((tooth) => {
        let box = GetBoundingBox (tooth);
        let min = box.GetMin ();
        let max = box.GetMax ();
        return DotVector3D (new Coord3D ((min.x + max.x) / 2.0, (min.y + max.y) / 2.0, (min.z + max.z) / 2.0), up);
    });
    let sorted = Array.from (heights).sort ((a, b) => a - b);
    let gap = 0.0;
    let split = 0.0;
    // each arch needs a minimum of teeth, so that isolated misdetected fragments are not taken for an arch
    let minTeeth = Math.max (3, Math.ceil (0.25 * sorted.length));
    for (let i = minTeeth; i <= sorted.length - minTeeth; i++) {
        if (sorted[i] - sorted[i - 1] > gap) {
            gap = sorted[i] - sorted[i - 1];
            split = (sorted[i] + sorted[i - 1]) / 2.0;
        }
    }
    let sizes = teeth.map ((tooth) => {
        let box = GetBoundingBox (tooth);
        return CoordDistance3D (box.GetMin (), box.GetMax ());
    }).sort ((a, b) => a - b);
    // a single arch has no significant gap: keep the direction chosen by the user
    if (gap < 0.4 * sizes[Math.floor (sizes.length / 2)]) {
        return null;
    }
    return split;
}

// For every tooth returns the occlusal direction: the up vector for the lower arch, its opposite for the upper
// arch (whose teeth chew downwards). With a single arch every tooth gets the up vector.
function GetArchDirections (teeth, up, modelHeight)
{
    let split = FindArchSplit (teeth, up);
    if (split === null) {
        // a single arch: the crowns lie on the side of the model (along the up axis) opposite to the gum base, so
        // a lone upper arch gets the flipped direction even when the user left the up vector as it was
        let heights = teeth.map ((tooth) => {
            let box = GetBoundingBox (tooth);
            let min = box.GetMin ();
            let max = box.GetMax ();
            return DotVector3D (new Coord3D ((min.x + max.x) / 2.0, (min.y + max.y) / 2.0, (min.z + max.z) / 2.0), up);
        });
        let meanHeight = heights.reduce ((sum, height) => sum + height, 0.0) / Math.max (1, heights.length);
        let direction = meanHeight < modelHeight ? new Coord3D (-up.x, -up.y, -up.z) : up;
        return teeth.map (() => direction);
    }
    let flipped = new Coord3D (-up.x, -up.y, -up.z);
    return teeth.map ((tooth) => {
        let box = GetBoundingBox (tooth);
        let min = box.GetMin ();
        let max = box.GetMax ();
        let height = DotVector3D (new Coord3D ((min.x + max.x) / 2.0, (min.y + max.y) / 2.0, (min.z + max.z) / 2.0), up);
        return height > split ? flipped : up;
    });
}

// Converts the viewer up vector to the model space (the displayed object is rotated by the model loader).
export function GetModelUpDirection (viewer, mainObject)
{
    let cameraUp = viewer.GetCamera ().up;
    let up = new THREE.Vector3 (cameraUp.x, cameraUp.y, cameraUp.z);
    up.applyQuaternion (mainObject.quaternion.clone ().invert ());
    return new Coord3D (up.x, up.y, up.z).Normalize ();
}

// Returns a copy of the model where every mesh is divided in an upper and a lower arch mesh, or null when the
// model does not contain two separate arches.
export function SplitModelIntoArches (model, up)
{
    let teeth = GetToothLikeSegments (SegmentTeeth (model));
    let split = FindArchSplit (teeth, up);
    if (split === null) {
        return null;
    }

    let result = new Model ();
    result.SetName (model.GetName ());
    result.SetUnit (model.GetUnit ());
    for (let i = 0; i < model.MaterialCount (); i++) {
        result.AddMaterial (model.GetMaterial (i));
    }

    // index 0 = below the split plane (lower arch), index 1 = above it (upper arch)
    let archNames = ['Lower arch', 'Upper arch'];
    let archMeshes = [new Mesh (), new Mesh ()];
    archMeshes.forEach ((mesh, index) => mesh.SetName (archNames[index]));

    model.EnumerateMeshInstances ((meshInstance) => {
        let mesh = meshInstance.GetTransformedMesh ();
        // old vertex/normal/color/uv index -> index in the new arch mesh, so shared data is copied only once
        let archMaps = [new Map (), new Map ()];
        for (let i = 0; i < mesh.TriangleCount (); i++) {
            let triangle = mesh.GetTriangle (i);
            let centroid = new Coord3D (0.0, 0.0, 0.0);
            for (let index of [triangle.v0, triangle.v1, triangle.v2]) {
                let vertex = mesh.GetVertex (index);
                centroid.x += vertex.x / 3.0;
                centroid.y += vertex.y / 3.0;
                centroid.z += vertex.z / 3.0;
            }
            // a triangle belongs to the arch where its centroid lies
            let arch = DotVector3D (centroid, up) > split ? 1 : 0;
            let target = archMeshes[arch];
            let maps = archMaps[arch];
            let copy = (key, index, add, getter) => {
                if (index === null) {
                    return null;
                }
                let mapKey = key + ':' + index;
                if (!maps.has (mapKey)) {
                    maps.set (mapKey, add.call (target, getter.call (mesh, index).Clone ()));
                }
                return maps.get (mapKey);
            };
            let newTriangle = new Triangle (
                copy ('v', triangle.v0, target.AddVertex, mesh.GetVertex),
                copy ('v', triangle.v1, target.AddVertex, mesh.GetVertex),
                copy ('v', triangle.v2, target.AddVertex, mesh.GetVertex)
            );
            if (triangle.HasVertexColors ()) {
                newTriangle.SetVertexColors (
                    copy ('c', triangle.c0, target.AddVertexColor, mesh.GetVertexColor),
                    copy ('c', triangle.c1, target.AddVertexColor, mesh.GetVertexColor),
                    copy ('c', triangle.c2, target.AddVertexColor, mesh.GetVertexColor)
                );
            }
            if (triangle.HasNormals ()) {
                newTriangle.SetNormals (
                    copy ('n', triangle.n0, target.AddNormal, mesh.GetNormal),
                    copy ('n', triangle.n1, target.AddNormal, mesh.GetNormal),
                    copy ('n', triangle.n2, target.AddNormal, mesh.GetNormal)
                );
            }
            if (triangle.HasTextureUVs ()) {
                newTriangle.SetTextureUVs (
                    copy ('u', triangle.u0, target.AddTextureUV, mesh.GetTextureUV),
                    copy ('u', triangle.u1, target.AddTextureUV, mesh.GetTextureUV),
                    copy ('u', triangle.u2, target.AddTextureUV, mesh.GetTextureUV)
                );
            }
            newTriangle.SetMaterial (triangle.mat);
            newTriangle.SetCurve (triangle.curve);
            target.AddTriangle (newTriangle);
        }
    });

    // an arch without triangles is not added to the model
    for (let mesh of archMeshes) {
        if (mesh.TriangleCount () > 0) {
            result.AddMeshToRootNode (mesh);
        }
    }
    return result;
}

// In the reference picture the arch fills about 81% of the grid width and its front edge sits at about 21% of the
// grid height below the top edge.
const gridArchWidthRatio = 0.81;
const gridFrontOffsetRatio = 0.21;
const gridBarThickness = 2.0;

// Mirror symmetry axis of an arch seen from the occlusal side. The points are (u, v, h): coordinates in the occlusal
// plane and height along the occlusal direction. The visible surface is sampled on a height map and the axis is the
// line whose mirror image matches the map best: with the palate in the scan it is the palatal midline, so it does not
// depend on which segments were accepted as teeth. Returns the axis as normal angle and offset (u cos + v sin = offset).
function FindSymmetryAxis (points)
{
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let [u, v] of points) {
        minU = Math.min (minU, u);
        maxU = Math.max (maxU, u);
        minV = Math.min (minV, v);
        maxV = Math.max (maxV, v);
    }
    let size = Math.max (maxU - minU, maxV - minV);
    if (size <= 0.0) {
        return null;
    }
    let cell = size / 120.0;
    let countU = Math.ceil ((maxU - minU) / cell) + 1;
    let countV = Math.ceil ((maxV - minV) / cell) + 1;
    // highest point of each cell: the surface seen looking at the chewing surfaces
    let heights = new Float64Array (countU * countV).fill (-Infinity);
    for (let [u, v, h] of points) {
        let index = Math.floor ((u - minU) / cell) + Math.floor ((v - minV) / cell) * countU;
        heights[index] = Math.max (heights[index], h);
    }
    let cells = [];
    let minH = Infinity, maxH = -Infinity;
    for (let j = 0; j < countV; j++) {
        for (let i = 0; i < countU; i++) {
            let h = heights[i + j * countU];
            if (h > -Infinity) {
                cells.push ([minU + (i + 0.5) * cell, minV + (j + 0.5) * cell, h]);
                minH = Math.min (minH, h);
                maxH = Math.max (maxH, h);
            }
        }
    }
    // a cell mirrored outside the arch costs as much as a big height mismatch
    let missingCost = 0.5 * (maxH - minH);
    let meanU = cells.reduce ((sum, c) => sum + c[0], 0.0) / cells.length;
    let meanV = cells.reduce ((sum, c) => sum + c[1], 0.0) / cells.length;

    let GetCost = (angle, offset) => {
        let nu = Math.cos (angle);
        let nv = Math.sin (angle);
        let cost = 0.0;
        for (let [u, v, h] of cells) {
            let distance = 2.0 * (u * nu + v * nv - offset);
            let i = Math.floor ((u - distance * nu - minU) / cell);
            let j = Math.floor ((v - distance * nv - minV) / cell);
            let mirrored = (i >= 0 && j >= 0 && i < countU && j < countV) ? heights[i + j * countU] : -Infinity;
            cost += mirrored > -Infinity ? Math.abs (h - mirrored) : missingCost;
        }
        return cost;
    };

    let best = { cost : Infinity, angle : 0.0, offset : 0.0 };
    let Search = (fromAngle, toAngle, angleStep, getCenter, offsetRange, offsetStep) => {
        for (let angle = fromAngle; angle < toAngle; angle += angleStep) {
            let center = getCenter (angle);
            for (let offset = center - offsetRange; offset <= center + offsetRange; offset += offsetStep) {
                let cost = GetCost (angle, offset);
                if (cost < best.cost) {
                    best = { cost, angle, offset };
                }
            }
        }
    };
    // coarse search over every direction, then a finer one around the best axis
    Search (0.0, Math.PI, Math.PI / 90.0, (angle) => meanU * Math.cos (angle) + meanV * Math.sin (angle), 0.2 * size, cell);
    let coarse = best;
    Search (coarse.angle - Math.PI / 90.0, coarse.angle + Math.PI / 90.0, Math.PI / 1800.0, () => coarse.offset, 2.0 * cell, cell / 8.0);
    return best;
}

// Axes of an arch in the occlusal plane (normal is the occlusal direction): sagittal runs along the symmetry axis
// of archPoints towards the incisors, side is across the arch and axisPoint lies on the symmetry axis.
function GetArchAxes (normal, toothPoints, archPoints)
{
    let helper = Math.abs (normal.x) < 0.9 ? new THREE.Vector3 (1, 0, 0) : new THREE.Vector3 (0, 1, 0);
    let e1 = new THREE.Vector3 ().crossVectors (normal, helper).normalize ();
    let e2 = new THREE.Vector3 ().crossVectors (normal, e1);

    // (e1, e2) is an arbitrary basis of the occlusal plane
    let planePoints = archPoints.map ((point) => {
        return [point.dot (e1), point.dot (e2), point.dot (normal)];
    });
    let axis = FindSymmetryAxis (planePoints);
    if (axis === null) {
        return null;
    }
    // the transverse direction is perpendicular to the symmetry axis, the sagittal one runs along it
    let transverse = e1.clone ().multiplyScalar (Math.cos (axis.angle)).addScaledVector (e2, Math.sin (axis.angle));
    let sagittal = new THREE.Vector3 ().crossVectors (normal, transverse);
    let axisPoint = transverse.clone ().multiplyScalar (axis.offset);

    // the arch narrows towards the incisors and widens at the molars: the narrower end of the teeth is the front
    let along = toothPoints.map ((point) => point.dot (sagittal));
    let minAlong = along.reduce ((a, b) => Math.min (a, b), Infinity);
    let maxAlong = along.reduce ((a, b) => Math.max (a, b), -Infinity);
    let GetEndWidth = (isFront) => {
        let distances = [];
        toothPoints.forEach ((point, index) => {
            let position = (along[index] - minAlong) / (maxAlong - minAlong);
            if (isFront ? position > 0.75 : position < 0.25) {
                distances.push (Math.abs (point.dot (transverse) - axis.offset));
            }
        });
        // a high percentile instead of the maximum, so a few stray vertices do not matter
        distances.sort ((a, b) => a - b);
        return distances.length > 0 ? distances[Math.floor (0.9 * (distances.length - 1))] : 0.0;
    };
    if (GetEndWidth (true) > GetEndWidth (false)) {
        sagittal.negate ();
    }
    let side = new THREE.Vector3 ().crossVectors (sagittal, normal);
    return { sagittal, side, axisPoint };
}

// Places the grid on the occlusal plane of an arch: x across the arch, y towards the incisors, z along the
// occlusal direction (towards the viewer looking at the chewing surfaces). The central axis of the grid lies on the
// symmetry axis of archVertices (the whole arch mesh, palate included); the teeth give the size and the front side.
function CreateArchGrid (teeth, occlusalDirection, archVertices)
{
    let normal = new THREE.Vector3 (occlusalDirection.x, occlusalDirection.y, occlusalDirection.z).normalize ();

    let allVertices = [];
    let toothTops = [];
    for (let tooth of teeth) {
        let { vertices } = GetWeldedMesh (tooth);
        let top = -Infinity;
        for (let vertex of vertices) {
            let point = new THREE.Vector3 (vertex.x, vertex.y, vertex.z);
            top = Math.max (top, point.dot (normal));
            allVertices.push (point);
        }
        toothTops.push (top);
    }

    let axes = GetArchAxes (normal, allVertices, archVertices.length > 0 ? archVertices : allVertices);
    if (axes === null) {
        return null;
    }
    let { sagittal, side, axisPoint } = axes;

    // extent of the arch in the grid reference frame (side = x, sagittal = y), x measured from the symmetry axis
    let axisX = axisPoint.dot (side);
    let halfWidth = 0.0, minY = Infinity, maxY = -Infinity;
    for (let point of allVertices) {
        halfWidth = Math.max (halfWidth, Math.abs (point.dot (side) - axisX));
        minY = Math.min (minY, point.dot (sagittal));
        maxY = Math.max (maxY, point.dot (sagittal));
    }
    // a deep arch needs a bigger grid, so that its back still fits inside; the grid is centered on the axis, so
    // its width covers the widest side
    let scale = Math.max (
        2.0 * halfWidth / (gridArchWidthRatio * dentalGridWidth),
        (maxY - minY) / ((1.0 - gridFrontOffsetRatio - 0.03) * dentalGridHeight)
    );
    // the grid is shifted so that the front of the arch lands at the offset of the reference picture
    let topY = maxY + gridFrontOffsetRatio * dentalGridHeight * scale;
    let centerY = topY - 0.5 * dentalGridHeight * scale;
    // the grid lies at the median height of the tooth tops, i.e. on the chewing surfaces
    let depth = Array.from (toothTops).sort ((a, b) => a - b)[Math.floor (toothTops.length / 2)];
    let origin = new THREE.Vector3 ()
        .addScaledVector (side, axisX)
        .addScaledVector (sagittal, centerY)
        .addScaledVector (normal, depth);

    let placement = new THREE.Matrix4 ().makeBasis (side, sagittal, normal);
    placement.scale (new THREE.Vector3 (scale, scale, scale));
    placement.setPosition (origin);

    // every black bar of the reference SVG is one box instance: a single draw call for the whole grid
    let grid = new THREE.InstancedMesh (
        new THREE.BoxGeometry (1, 1, 1),
        new THREE.MeshBasicMaterial ({ color : 0x000000 }),
        dentalGridRects.length
    );
    let local = new THREE.Matrix4 ();
    dentalGridRects.forEach (([x, y, width, height], index) => {
        local.compose (
            new THREE.Vector3 (x + width / 2.0 - dentalGridWidth / 2.0, dentalGridHeight / 2.0 - y - height / 2.0, 0.0),
            new THREE.Quaternion (),
            new THREE.Vector3 (width, height, gridBarThickness)
        );
        grid.setMatrixAt (index, new THREE.Matrix4 ().multiplyMatrices (placement, local));
    });
    grid.instanceMatrix.needsUpdate = true;
    grid.frustumCulled = false;
    return grid;
}

// Finds the arch mesh of a split model that is the closest (along the up direction) to the given teeth.
function GetNearestArchName (model, teeth, up)
{
    let height = (box) => DotVector3D (new Coord3D ((box.GetMin ().x + box.GetMax ().x) / 2.0, (box.GetMin ().y + box.GetMax ().y) / 2.0, (box.GetMin ().z + box.GetMax ().z) / 2.0), up);
    let teethHeight = teeth.reduce ((sum, tooth) => sum + height (GetBoundingBox (tooth)), 0.0) / teeth.length;
    let bestName = null;
    let bestDistance = Infinity;
    model.EnumerateMeshInstances ((meshInstance) => {
        let distance = Math.abs (height (GetBoundingBox (meshInstance)) - teethHeight);
        if (distance < bestDistance) {
            bestDistance = distance;
            bestName = meshInstance.GetMesh ().GetName ();
        }
    });
    return bestName;
}

// Recognizes a model containing a single dental arch and returns its orientation in model coordinates: up is the
// axis (X, Y or Z) along which the teeth are the thinnest, occlusal points from the roots to the chewing surfaces,
// front points towards the incisors, axisPoint lies on the arch midline, isUpper tells if the chewing surfaces
// look down (occlusal opposite to up) and gumHeight is the height of the gum margin of the teeth, measured from the
// origin towards the roots (opposite to occlusal); toothCenters are the centers of the teeth.
// Returns null for other models, and for models with both arches.
export function DetectArchOrientation (model)
{
    let teeth = GetToothLikeSegments (SegmentTeeth (model));
    if (teeth.length < 3) {
        return null;
    }
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (let tooth of teeth) {
        let box = GetBoundingBox (tooth);
        let [boxMin, boxMax] = [box.GetMin (), box.GetMax ()];
        [boxMin.x, boxMin.y, boxMin.z].forEach ((value, index) => {
            min[index] = Math.min (min[index], value);
        });
        [boxMax.x, boxMax.y, boxMax.z].forEach ((value, index) => {
            max[index] = Math.max (max[index], value);
        });
    }
    // an arch is much wider and deeper than the height of its teeth
    let sizes = max.map ((value, index) => value - min[index]);
    let upIndex = sizes.indexOf (Math.min (...sizes));
    if (sizes.some ((size, index) => index !== upIndex && sizes[upIndex] > 0.6 * size)) {
        return null;
    }
    let up = new Coord3D (upIndex === 0 ? 1.0 : 0.0, upIndex === 1 ? 1.0 : 0.0, upIndex === 2 ? 1.0 : 0.0);
    if (FindArchSplit (teeth, up) !== null) {
        return null;
    }

    let modelBox = GetBoundingBox (model);
    let modelCenter = new Coord3D ((modelBox.GetMin ().x + modelBox.GetMax ().x) / 2.0, (modelBox.GetMin ().y + modelBox.GetMax ().y) / 2.0, (modelBox.GetMin ().z + modelBox.GetMax ().z) / 2.0);
    let occlusal = GetArchDirections (teeth, up, DotVector3D (modelCenter, up))[0];
    let normal = new THREE.Vector3 (occlusal.x, occlusal.y, occlusal.z);
    // tooth vertices as in the grid, so the front side is the same one the grid uses
    let toothPoints = [];
    // the teeth segments end at the grooves between teeth and gum: their farthest point from the chewing surfaces
    // is on the gum margin (the median ignores palate folds taken for teeth)
    let toothRootHeights = [];
    let toothCenters = [];
    for (let tooth of teeth) {
        let rootHeight = -Infinity;
        let center = new Coord3D (0.0, 0.0, 0.0);
        let { vertices } = GetWeldedMesh (tooth);
        for (let vertex of vertices) {
            let point = new THREE.Vector3 (vertex.x, vertex.y, vertex.z);
            toothPoints.push (point);
            rootHeight = Math.max (rootHeight, -point.dot (normal));
            center.x += vertex.x / vertices.length;
            center.y += vertex.y / vertices.length;
            center.z += vertex.z / vertices.length;
        }
        toothRootHeights.push (rootHeight);
        toothCenters.push (center);
    }
    toothRootHeights.sort ((a, b) => a - b);
    let archPoints = [];
    model.EnumerateVertices ((vertex) => {
        archPoints.push (new THREE.Vector3 (vertex.x, vertex.y, vertex.z));
    });
    let axes = GetArchAxes (normal, toothPoints, archPoints);
    if (axes === null) {
        return null;
    }
    return {
        up : up,
        occlusal : occlusal,
        front : new Coord3D (axes.sagittal.x, axes.sagittal.y, axes.sagittal.z),
        axisPoint : new Coord3D (axes.axisPoint.x, axes.axisPoint.y, axes.axisPoint.z),
        isUpper : DotVector3D (occlusal, up) < 0.0,
        gumHeight : toothRootHeights[Math.floor (toothRootHeights.length / 2)],
        toothCenters : toothCenters
    };
}

// Transformation of the root node of the model (it holds the model rotation) as a three.js matrix: the engine and
// three.js store the matrices with the same layout.
function GetRootMatrix (model)
{
    return new THREE.Matrix4 ().fromArray (model.GetRootNode ().GetTransformation ().GetMatrix ().Get ());
}

// Vertices of the arch mesh with the given name (the whole model when no mesh has that name).
function GetArchVertices (model, archName)
{
    let vertices = [];
    let all = [];
    model.EnumerateMeshInstances ((meshInstance) => {
        let isArch = meshInstance.GetMesh ().GetName () === archName;
        meshInstance.EnumerateVertices ((vertex) => {
            let point = new THREE.Vector3 (vertex.x, vertex.y, vertex.z);
            all.push (point);
            if (isArch) {
                vertices.push (point);
            }
        });
    });
    return vertices.length > 0 ? vertices : all;
}

// Draws the cusp markers and the reference grids of the arches, and keeps them in sync with the arch selection
// and with the cusps toggle button.
export class CuspTool
{
    constructor (viewer)
    {
        this.viewer = viewer;
        this.gridButton = null;
        this.cuspsButton = null;
        this.showCusps = true;
        this.archFilter = false;
        this.selectedArch = null;
        this.gridObjects = [];
        this.extraObject = null;
        this.showGrid = false;
        this.model = null;
        this.mainObject = null;
        // model the markers were computed on, and its root node transformation at that time (see FollowModelTransformation)
        this.shownModel = null;
        this.shownRootMatrix = null;
        // one group of cusp markers per arch, moved with the model when it rotates or moves
        this.cuspGroups = [];
    }

    // The toggle is hidden until the grid is enabled.
    SetCuspsButton (button)
    {
        this.cuspsButton = button;
        this.cuspsButton.Show (false);
    }

    // Shows or hides only the red markers: the grids are not affected.
    SetCuspsVisible (isVisible)
    {
        this.showCusps = isVisible;
        this.cuspsButton.SetSelected (isVisible);
        this.UpdateGridVisibility ();
    }

    AreCuspsVisible ()
    {
        return this.showCusps;
    }

    SetGridButton (button)
    {
        this.gridButton = button;
    }

    IsGridActive ()
    {
        return this.showGrid;
    }

    // Once the model is split into arches, a grid is shown only while its arch mesh is selected.
    SetArchFilter (isActive)
    {
        this.archFilter = isActive;
        this.selectedArch = null;
        this.UpdateGridVisibility ();
    }

    // Called when the mesh selection changes (archName is the selected mesh name or null).
    SetSelectedArch (archName)
    {
        this.selectedArch = archName;
        this.UpdateGridVisibility ();
    }

    // An arch group is visible when no filter is active or when its arch is selected; the markers inside it
    // follow the cusps toggle.
    UpdateGridVisibility ()
    {
        for (let grid of this.gridObjects) {
            grid.visible = !this.archFilter || grid.userData.arch === this.selectedArch;
        }
        for (let cuspGroup of this.cuspGroups) {
            cuspGroup.visible = this.showCusps;
        }
        this.viewer.Render ();
    }

    // True when markers or grids are shown.
    HasObjects ()
    {
        return this.extraObject !== null;
    }

    // Called after the model rotation or move changed the root node transformation of the model: the cusp markers
    // move with the teeth, while the grids stay where they are. Nothing is computed again, so it is immediate. Returns false
    // when the shown objects belong to another model (they are left as they are).
    FollowModelTransformation (model)
    {
        if (this.extraObject === null || model !== this.shownModel) {
            return false;
        }
        // the markers are in the model coordinates of the time they were computed: root now * (root then)^-1
        let delta = GetRootMatrix (model).multiply (this.shownRootMatrix.clone ().invert ());
        for (let cuspGroup of this.cuspGroups) {
            delta.decompose (cuspGroup.position, cuspGroup.quaternion, cuspGroup.scale);
        }
        this.viewer.Render ();
        return true;
    }

    // Enables or disables the grid (and the cusp markers) for the given model.
    SetGridActive (isActive, model, mainObject)
    {
        this.showGrid = isActive;
        if (model === null) {
            this.archFilter = false;
            this.selectedArch = null;
        }
        this.Update (model, mainObject);
    }

    // Rebuilds the extra objects and the buttons state; the cusps toggle is reset to on every time.
    Update (model, mainObject)
    {
        this.gridButton.SetSelected (this.showGrid);
        // the cusps toggle exists only with the grid and starts enabled
        this.cuspsButton.Show (this.showGrid);
        this.showCusps = true;
        this.cuspsButton.SetSelected (true);
        this.Refresh (model, mainObject);
    }

    // Rebuilds the markers and the grids for the given model (e.g. after a rotation), keeping the state of the buttons.
    Refresh (model, mainObject)
    {
        this.RemoveObjects ();
        if (model === null || !this.showGrid) {
            return;
        }
        this.Show (model, mainObject);
    }

    // Removes the markers and the grids, for example while the model rotates under them; the state of the tool stays.
    RemoveObjects ()
    {
        if (this.extraObject !== null) {
            this.viewer.RemoveExtraObject (this.extraObject);
            this.extraObject = null;
        }
        this.gridObjects = [];
        this.cuspGroups = [];
        this.shownModel = null;
        this.shownRootMatrix = null;
    }

    // Uses the viewer up vector as occlusal direction, so the user can pick it with the up vector buttons.
    // The model data keeps the file coordinates, while the displayed object is rotated by the model loader,
    // so the occlusal direction and the markers are converted between the two spaces.
    Show (model, mainObject)
    {
        let boundingBox = GetBoundingBox (model);
        let radius = 0.004 * CoordDistance3D (boundingBox.GetMin (), boundingBox.GetMax ());
        let globalUp = GetModelUpDirection (this.viewer, mainObject);
        // all segments are kept: the ones rejected as teeth (gum) may still hide fused molars
        let segments = SegmentTeeth (model);
        let teeth = GetToothLikeSegments (segments);
        let modelCenter = new Coord3D ((boundingBox.GetMin ().x + boundingBox.GetMax ().x) / 2.0, (boundingBox.GetMin ().y + boundingBox.GetMax ().y) / 2.0, (boundingBox.GetMin ().z + boundingBox.GetMax ().z) / 2.0);
        let directions = GetArchDirections (teeth, globalUp, DotVector3D (modelCenter, globalUp));

        let extraObject = new THREE.Object3D ();
        extraObject.quaternion.copy (mainObject.quaternion);

        // markers and grids of an arch are shown only while that arch is selected; the markers of an arch are in a
        // group of their own, which the cusps toggle hides and which follows the model rotation
        let archGroups = new Map ();
        let cuspGroups = new Map ();
        for (let direction of new Set (directions)) {
            let archTeeth = teeth.filter ((_, index) => directions[index] === direction);
            let group = new THREE.Object3D ();
            group.userData.arch = GetNearestArchName (model, archTeeth, globalUp);
            archGroups.set (direction, group);
            extraObject.add (group);
            this.gridObjects.push (group);
            let cuspGroup = new THREE.Object3D ();
            cuspGroups.set (direction, cuspGroup);
            group.add (cuspGroup);
            this.cuspGroups.push (cuspGroup);
        }

        {
            // each tooth is analyzed on its own, so a whole dentition gives up to 6 cusps per tooth
            let material = new THREE.MeshBasicMaterial ({
                color : 0xe53935
            });
            let toothCusps = [];
            for (let [index, tooth] of teeth.entries ()) {
                let cusps = DetectCusps (tooth, {
                    upDirection : GetToothAxis (tooth, directions[index]),
                    minRelativeProminence : 0.03,
                    minRelativeDistance : 0.15,
                    minRelativeHeight : 0.5,
                    maxCount : maxCuspCount
                });
                // cusps are tagged so the toggle can hide them without touching the grid
                for (let cusp of cusps) {
                    let marker = new THREE.Mesh (new THREE.SphereGeometry (radius, 16, 12), material);
                    marker.position.set (cusp.position.x, cusp.position.y, cusp.position.z);
                    cuspGroups.get (directions[index]).add (marker);
                    // remembered as crown height reference for the gum cusps
                    toothCusps.push ({ position : cusp.position, direction : directions[index] });
                }
            }

            // Distal molars are often fused with the gum segment: its crown-height cusps are recovered too.
            for (let cusp of GetGumCusps (segments, teeth, toothCusps, directions)) {
                let marker = new THREE.Mesh (new THREE.SphereGeometry (radius, 16, 12), material);
                marker.position.set (cusp.position.x, cusp.position.y, cusp.position.z);
                cuspGroups.get (cusp.direction).add (marker);
            }
        }

        if (this.showGrid) {
            // one grid per arch
            for (let direction of new Set (directions)) {
                let archTeeth = teeth.filter ((_, index) => directions[index] === direction);
                if (archTeeth.length >= 3) {
                    let group = archGroups.get (direction);
                    let grid = CreateArchGrid (archTeeth, direction, GetArchVertices (model, group.userData.arch));
                    if (grid !== null) {
                        group.add (grid);
                    }
                }
            }
        }
        this.extraObject = extraObject;
        this.shownModel = model;
        this.shownRootMatrix = GetRootMatrix (model);
        this.viewer.AddExtraObject (extraObject);
        this.UpdateGridVisibility ();
    }
}