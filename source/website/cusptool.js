import { SegmentTeeth } from '../engine/model/toothsegmentation.js';
import { GetBoundingBox } from '../engine/model/modelutils.js';
import { GetWeldedMesh } from '../engine/model/weldedmesh.js';
import { Model } from '../engine/model/model.js';
import { Mesh } from '../engine/model/mesh.js';
import { Triangle } from '../engine/model/triangle.js';
import { Coord3D, DotVector3D, CoordDistance3D } from '../engine/geometry/coord3d.js';

import { AddDiv, ClearDomElement } from '../engine/viewer/domutils.js';
import { FLoc, Loc } from '../engine/core/localization.js';

import { dentalGridRects, dentalGridWidth, dentalGridHeight } from './dentalgrid.js';

import * as THREE from 'three';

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

// The crowns are the part of the arch close to the plane of the picked cusps: from this depth towards the roots to a
// quarter of it on the other side (incisal edges past the plane). Scan coordinates are taken as mm.
const gridCrownDepth = 5.0;

// Eigenvector of the covariance of the points with the largest eigenvalue, or the smallest one when smallest is true,
// by power iteration from start (which also gives the result when the points do not define a direction).
function GetPrincipalDirection (points, start, smallest)
{
    let center = new THREE.Vector3 ();
    for (let point of points) {
        center.addScaledVector (point, 1.0 / points.length);
    }
    let cov = [0, 0, 0, 0, 0, 0];
    for (let point of points) {
        let x = point.x - center.x, y = point.y - center.y, z = point.z - center.z;
        cov[0] += x * x; cov[1] += x * y; cov[2] += x * z;
        cov[3] += y * y; cov[4] += y * z; cov[5] += z * z;
    }
    // trace * I - cov has the same eigenvectors with the order of the eigenvalues reversed
    let trace = cov[0] + cov[3] + cov[5];
    let direction = start.clone ().normalize ();
    for (let i = 0; i < 100; i++) {
        let next = new THREE.Vector3 (
            cov[0] * direction.x + cov[1] * direction.y + cov[2] * direction.z,
            cov[1] * direction.x + cov[3] * direction.y + cov[4] * direction.z,
            cov[2] * direction.x + cov[4] * direction.y + cov[5] * direction.z
        );
        if (smallest) {
            next = direction.clone ().multiplyScalar (trace).sub (next);
        }
        if (next.lengthSq () < 1.0e-24) {
            break;
        }
        direction = next.normalize ();
    }
    return direction;
}

// Value at the given fraction (0 to 1) of the sorted values.
function GetPercentile (values, fraction)
{
    let sorted = Array.from (values).sort ((a, b) => a - b);
    return sorted[Math.floor (fraction * (sorted.length - 1))];
}

function GetMidpoint (a, b)
{
    return a.clone ().add (b).multiplyScalar (0.5);
}

// Places the grid on an arch from the points picked by the user: the two disto-palatal cusps of 5/5 and the two
// cusps of 3/3 give the plane the grid rests on (least squares plane, the grid touches the highest cusp), the four
// points on the palatal suture give the central line of the grid (their regression line on that plane), and the
// incisors side is the one of 3/3. In the grid frame x is across the arch, y towards the incisors, z towards the
// chewing surfaces. Size and front offset follow the reference picture, measured on the crowns (the arch vertices
// near the plane). Returns null when the points do not define a plane and a direction.
function CreateArchGrid (cusps5, cusps3, suture, archVertices)
{
    let center5 = GetMidpoint (cusps5[0], cusps5[1]);
    let center3 = GetMidpoint (cusps3[0], cusps3[1]);
    let front = center3.clone ().sub (center5);
    let across = cusps5[1].clone ().sub (cusps5[0]);
    let start = new THREE.Vector3 ().crossVectors (front, across);
    if (front.lengthSq () === 0.0 || start.length () < 0.05 * front.length () * across.length ()) {
        return null;
    }
    let cusps = [...cusps5, ...cusps3];
    let normal = GetPrincipalDirection (cusps, start, true);
    // gum, palate and base are on the roots side of the cusps: the normal points the other way
    let cuspHeight = cusps.reduce ((sum, cusp) => sum + cusp.dot (normal), 0.0) / cusps.length;
    if (archVertices.length > 0 && GetPercentile (archVertices.map ((point) => point.dot (normal)), 0.5) > cuspHeight) {
        normal.negate ();
    }
    let depth = Math.max (...cusps.map ((cusp) => cusp.dot (normal)));

    // the regression line of the suture points projected on the plane; without a direction of their own, the one
    // from 5/5 to 3/3
    let ToPlane = (point) => point.clone ().addScaledVector (normal, -point.dot (normal));
    let sagittal = ToPlane (GetPrincipalDirection (suture.map (ToPlane), ToPlane (front), false)).normalize ();
    if (sagittal.lengthSq () === 0.0) {
        return null;
    }
    if (sagittal.dot (front) < 0.0) {
        sagittal.negate ();
    }
    let side = new THREE.Vector3 ().crossVectors (sagittal, normal);
    let axisX = suture.reduce ((sum, point) => sum + point.dot (side), 0.0) / suture.length;

    // extent of the crowns in the grid frame, x measured from the central line; percentiles, so a few stray
    // vertices do not matter
    let crowns = archVertices.filter ((point) => {
        let height = point.dot (normal) - depth;
        return height > -gridCrownDepth && height < 0.25 * gridCrownDepth;
    });
    if (crowns.length < 10) {
        crowns = archVertices.length > 0 ? archVertices : cusps;
    }
    let halfWidth = GetPercentile (crowns.map ((point) => Math.abs (point.dot (side) - axisX)), 0.995);
    let along = crowns.map ((point) => point.dot (sagittal));
    let minY = GetPercentile (along, 0.005);
    let maxY = GetPercentile (along, 0.995);
    // a deep arch needs a bigger grid, so that its back still fits inside; the grid is centered on the central
    // line, so its width covers the widest side
    let scale = Math.max (
        2.0 * halfWidth / (gridArchWidthRatio * dentalGridWidth),
        (maxY - minY) / ((1.0 - gridFrontOffsetRatio - 0.03) * dentalGridHeight)
    );
    if (!(scale > 0.0)) {
        return null;
    }
    // the grid is shifted so that the front of the arch lands at the offset of the reference picture
    let topY = maxY + gridFrontOffsetRatio * dentalGridHeight * scale;
    let centerY = topY - 0.5 * dentalGridHeight * scale;
    // the bars are boxes centered on the origin: their lower face rests on the highest cusp
    let origin = new THREE.Vector3 ()
        .addScaledVector (side, axisX)
        .addScaledVector (sagittal, centerY)
        .addScaledVector (normal, depth + 0.5 * gridBarThickness * scale);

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
    // the plane of the grid (through the middle of its bars), its axes and its width, for the tools that draw on it
    grid.userData.frame = { origin, side, sagittal, normal, size : dentalGridWidth * scale };
    return grid;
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

// The points the user picks to place the grid, in this order: the disto-palatal cusps of 5/5, the cusps of 3/3 and
// four points on the palatal suture.
const GridPointKind = {
    Cusp5 : 'cusp5',
    Cusp3 : 'cusp3',
    Suture : 'suture'
};
const gridPointSteps = [
    GridPointKind.Cusp5, GridPointKind.Cusp5,
    GridPointKind.Cusp3, GridPointKind.Cusp3,
    GridPointKind.Suture, GridPointKind.Suture, GridPointKind.Suture, GridPointKind.Suture
];

// Places the reference grid on an arch from points picked by the user (see CreateArchGrid): while the grid is on and
// not built yet, the clicks on the model add the points, shown as markers (cusps red, suture blue) that the toggle
// button hides. The grid is shown only while its arch is selected, once the model is split into arches.
export class CuspTool
{
    constructor (viewer)
    {
        this.viewer = viewer;
        this.gridButton = null;
        this.cuspsButton = null;
        this.showCusps = true;
        // the grid bars can be hidden on their own, keeping points and lines drawn on the grid plane
        this.gridToggleButton = null;
        this.showGridBars = true;
        this.archFilter = false;
        this.selectedArch = null;
        this.showGrid = false;
        this.model = null;
        this.mainObject = null;
        this.extraObject = null;
        // the group holds the markers and the grid of the arch, the marker group follows the model transformation
        this.archGroup = null;
        this.markerGroup = null;
        this.gridObject = null;
        // name of the arch mesh of the points (taken from the first one), and the points in the model coordinates
        // of shownRootMatrix
        this.arch = null;
        this.points = [];
        // the points of the built grid, in the model coordinates of that time (see GetGridPoints)
        this.gridPoints = null;
        // model the markers belong to, and its root node transformation at that time (see FollowModelTransformation)
        this.shownModel = null;
        this.shownRootMatrix = null;
        this.markerRadius = 1.0;
        this.panel = null;
        this.message = null;
        this.onGridBuilt = null;
        this.onGridRemoved = null;
        this.onStateChanged = null;
    }

    // Called when the grid is turned on or off, built or removed.
    SetStateHandler (handler)
    {
        this.onStateChanged = handler;
    }

    NotifyStateChanged ()
    {
        if (this.onStateChanged !== null) {
            this.onStateChanged ();
        }
    }

    // The toggle of the markers is hidden until the grid is enabled.
    SetCuspsButton (button)
    {
        this.cuspsButton = button;
        this.cuspsButton.Show (false);
    }

    // Shows or hides only the markers of the picked points: the grid is not affected.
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

    // The toggle is hidden until the grid is enabled.
    SetGridToggleButton (button)
    {
        this.gridToggleButton = button;
        this.gridToggleButton.Show (false);
    }

    // Shows or hides only the black bars of the grid: points and lines drawn on its plane stay.
    SetGridBarsVisible (isVisible)
    {
        this.showGridBars = isVisible;
        this.gridToggleButton.SetSelected (isVisible);
        this.UpdateGridVisibility ();
    }

    AreGridBarsVisible ()
    {
        return this.showGridBars;
    }

    SetGridButton (button)
    {
        this.gridButton = button;
    }

    // Called with the name of the arch mesh when a grid has been built from the picked points.
    SetGridBuiltHandler (handler)
    {
        this.onGridBuilt = handler;
    }

    // Called when the markers and the grid are removed: the objects added to the grid group are gone with them.
    SetGridRemovedHandler (handler)
    {
        this.onGridRemoved = handler;
    }

    // Group of the built grid (null without a grid): objects added to it stay fixed with the grid and are shown
    // with it. Its coordinates are the model coordinates of the time the grid was built.
    GetGridGroup ()
    {
        return this.gridObject !== null ? this.archGroup : null;
    }

    // Plane and axes of the built grid in the coordinates of the grid group: origin, side (across the arch),
    // sagittal (towards the incisors), normal (towards the chewing surfaces) and size (width of the grid). Null without
    // a grid.
    GetGridFrame ()
    {
        return this.gridObject !== null ? this.gridObject.userData.frame : null;
    }

    // Name of the arch mesh of the built grid (null without a grid).
    GetGridArch ()
    {
        return this.gridObject !== null ? this.arch : null;
    }

    // Radius of the point markers, relative to the model size.
    GetMarkerRadius ()
    {
        return this.markerRadius;
    }

    IsGridActive ()
    {
        return this.showGrid;
    }

    // True while the grid is on and waits for its points.
    IsPicking ()
    {
        return this.showGrid && this.extraObject !== null && this.gridObject === null;
    }

    // True when the grid has been built.
    HasGrid ()
    {
        return this.gridObject !== null;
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

    // The arch group is visible while the points are picked, when no filter is active or when its arch is selected;
    // the markers inside it follow the toggle.
    UpdateGridVisibility ()
    {
        if (this.extraObject !== null) {
            this.extraObject.visible = this.showGrid;
        }
        if (this.archGroup !== null) {
            this.archGroup.visible = this.IsPicking () || !this.archFilter || this.arch === this.selectedArch;
            this.markerGroup.visible = this.showCusps;
        }
        if (this.gridObject !== null) {
            this.gridObject.visible = this.showGridBars;
        }
        this.viewer.Render ();
    }

    // Called after the model rotation or move changed the root node transformation of the model: the markers move
    // with the teeth, while the grid stays where it is. Returns false when the tool shows nothing for this model.
    FollowModelTransformation (model)
    {
        if (this.extraObject === null || model !== this.shownModel) {
            return false;
        }
        this.GetDeltaMatrix ().decompose (this.markerGroup.position, this.markerGroup.quaternion, this.markerGroup.scale);
        this.viewer.Render ();
        return true;
    }

    // From the model coordinates of shownRootMatrix to the current ones: root now * (root then)^-1.
    GetDeltaMatrix ()
    {
        return GetRootMatrix (this.shownModel).multiply (this.shownRootMatrix.clone ().invert ());
    }

    // Enables or disables the grid for the given model. For the model the tool already works on, turning the grid
    // off only hides the points and the grid, and turning it on shows them again as they were (also a picking left
    // halfway); for another model, enabling starts the picking of the points, or builds the grid at once from
    // gridPoints (as GetGridPoints gives them, in the current model coordinates). The toggle is reset to on every time.
    SetGridActive (isActive, model, mainObject, gridPoints = null)
    {
        this.showGrid = isActive;
        if (model === null) {
            this.archFilter = false;
            this.selectedArch = null;
        }
        this.gridButton.SetSelected (this.showGrid);
        // the toggle exists only with the grid and starts enabled
        this.cuspsButton.Show (this.showGrid);
        this.showCusps = true;
        this.cuspsButton.SetSelected (true);
        this.gridToggleButton.Show (this.showGrid);
        this.showGridBars = true;
        this.gridToggleButton.SetSelected (true);
        let isKept = model !== null && gridPoints === null && this.extraObject !== null && this.shownModel === model;
        if (isKept) {
            this.UpdatePanelVisibility ();
            this.UpdateGridVisibility ();
        } else {
            this.Refresh (model, mainObject, gridPoints);
        }
        this.NotifyStateChanged ();
    }

    // Starts again for the given model, keeping the state of the buttons: the points are picked again.
    Refresh (model, mainObject, gridPoints = null)
    {
        this.RemoveObjects ();
        if (model === null || !this.showGrid) {
            return;
        }
        this.StartPicking (model, mainObject);
        if (gridPoints !== null && gridPoints.points.length === gridPointSteps.length) {
            this.arch = gridPoints.arch;
            this.archGroup.userData.arch = gridPoints.arch;
            for (let [x, y, z] of gridPoints.points) {
                this.AddPoint (new THREE.Vector3 (x, y, z));
            }
            this.BuildGrid ();
        }
    }

    // Removes the markers and the grid; the state of the tool stays.
    RemoveObjects ()
    {
        if (this.extraObject !== null) {
            this.viewer.RemoveExtraObject (this.extraObject);
            this.extraObject = null;
        }
        this.archGroup = null;
        this.markerGroup = null;
        this.gridObject = null;
        this.arch = null;
        this.points = [];
        this.gridPoints = null;
        this.shownModel = null;
        this.shownRootMatrix = null;
        this.message = null;
        if (this.panel !== null) {
            this.panel.remove ();
            this.panel = null;
        }
        if (this.onGridRemoved !== null) {
            this.onGridRemoved ();
        }
        this.NotifyStateChanged ();
    }

    // The markers and the grid are built in model coordinates, inside an object rotated like the displayed one.
    StartPicking (model, mainObject)
    {
        this.model = model;
        this.mainObject = mainObject;
        let boundingBox = GetBoundingBox (model);
        this.markerRadius = 0.004 * CoordDistance3D (boundingBox.GetMin (), boundingBox.GetMax ());
        this.extraObject = new THREE.Object3D ();
        this.extraObject.quaternion.copy (mainObject.quaternion);
        this.archGroup = new THREE.Object3D ();
        this.markerGroup = new THREE.Object3D ();
        this.archGroup.add (this.markerGroup);
        this.extraObject.add (this.archGroup);
        this.shownModel = model;
        this.shownRootMatrix = GetRootMatrix (model);
        this.viewer.AddExtraObject (this.extraObject);
        this.UpdatePanelVisibility ();
        this.UpdateGridVisibility ();
    }

    // The panel is shown only while the points are picked.
    UpdatePanelVisibility ()
    {
        let isNeeded = this.IsPicking ();
        if (isNeeded && this.panel === null) {
            this.panel = AddDiv (document.body, 'ov_grid_points_panel');
            this.UpdatePanel ();
        } else if (!isNeeded && this.panel !== null) {
            this.panel.remove ();
            this.panel = null;
        }
    }

    // Adds the clicked point (intersection with the model, in world coordinates) of the arch mesh with the given
    // name; the grid is built after the last one. All the points must be on the same arch.
    PickPoint (intersection, archName)
    {
        if (!this.IsPicking ()) {
            return;
        }
        if (this.arch !== null && archName !== this.arch) {
            this.message = Loc ('All the points must be on the same arch.');
            this.UpdatePanel ();
            return;
        }
        this.message = null;
        this.arch = archName;
        this.archGroup.userData.arch = archName;
        // world -> current model coordinates -> model coordinates of the markers
        let point = this.mainObject.worldToLocal (intersection.point.clone ());
        point.applyMatrix4 (this.GetDeltaMatrix ().invert ());
        this.AddPoint (point);
        if (this.points.length === gridPointSteps.length) {
            this.BuildGrid ();
        } else {
            this.UpdatePanel ();
        }
        this.viewer.Render ();
    }

    AddPoint (point)
    {
        let kind = gridPointSteps[this.points.length];
        let marker = new THREE.Mesh (
            new THREE.SphereGeometry (this.markerRadius, 16, 12),
            new THREE.MeshBasicMaterial ({ color : kind === GridPointKind.Suture ? 0x1e88e5 : 0xe53935 })
        );
        marker.position.copy (point);
        this.markerGroup.add (marker);
        this.points.push (point);
    }

    // Removes the last picked point.
    UndoPoint ()
    {
        if (!this.IsPicking () || this.points.length === 0) {
            return;
        }
        this.points.pop ();
        let marker = this.markerGroup.children[this.markerGroup.children.length - 1];
        this.markerGroup.remove (marker);
        marker.geometry.dispose ();
        marker.material.dispose ();
        if (this.points.length === 0) {
            this.arch = null;
        }
        this.message = null;
        this.UpdatePanel ();
        this.viewer.Render ();
    }

    // Builds the grid in the current model coordinates, where it stays when the model moves. When the points do not
    // define a grid, they are removed to be picked again.
    BuildGrid ()
    {
        let delta = this.GetDeltaMatrix ();
        let points = this.points.map ((point) => point.clone ().applyMatrix4 (delta));
        let grid = CreateArchGrid (points.slice (0, 2), points.slice (2, 4), points.slice (4, 8), GetArchVertices (this.model, this.arch));
        if (grid === null) {
            while (this.points.length > 0) {
                this.UndoPoint ();
            }
            this.message = Loc ('The points do not define a grid: pick them again.');
            this.UpdatePanel ();
            return;
        }
        this.gridObject = grid;
        this.archGroup.add (grid);
        this.gridPoints = {
            arch : this.arch,
            points : points.map ((point) => [point.x, point.y, point.z])
        };
        this.UpdatePanelVisibility ();
        this.UpdateGridVisibility ();
        if (this.onGridBuilt !== null) {
            this.onGridBuilt (this.arch);
        }
        this.NotifyStateChanged ();
    }

    // Arch and points of the built grid, in the model coordinates of the time it was built (null without a grid).
    GetGridPoints ()
    {
        return this.gridPoints;
    }

    // Tells which point to click next, with an undo button.
    UpdatePanel ()
    {
        if (this.panel === null) {
            return;
        }
        ClearDomElement (this.panel);
        let step = this.points.length;
        let kind = gridPointSteps[step];
        let text = null;
        if (kind === GridPointKind.Cusp5) {
            text = FLoc ('Click the disto-palatal cusp of 5/5 ({0} of 2)', step + 1);
        } else if (kind === GridPointKind.Cusp3) {
            text = FLoc ('Click the cusp of 3/3 ({0} of 2)', step - 1);
        } else {
            text = FLoc ('Click a point on the palatal suture ({0} of 4)', step - 3);
        }
        AddDiv (this.panel, 'ov_grid_points_text', text);
        if (this.message !== null) {
            AddDiv (this.panel, 'ov_grid_points_message', this.message);
        }
        if (step > 0) {
            let undoButton = AddDiv (this.panel, 'ov_grid_points_undo', Loc ('Undo last point'));
            undoButton.addEventListener ('click', () => {
                this.UndoPoint ();
            });
        }
        this.Resize ();
    }

    // Keeps the panel at the top center of the canvas.
    Resize ()
    {
        if (this.panel === null) {
            return;
        }
        let canvasRect = this.viewer.GetCanvas ().getBoundingClientRect ();
        let panelRect = this.panel.getBoundingClientRect ();
        this.panel.style.left = (canvasRect.left + (canvasRect.width - panelRect.width) / 2) + 'px';
        this.panel.style.top = (canvasRect.top + 10) + 'px';
    }
}
