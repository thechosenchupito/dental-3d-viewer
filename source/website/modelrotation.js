import { Matrix } from '../engine/geometry/matrix.js';
import { Transformation } from '../engine/geometry/transformation.js';
import { GetBoundingBox } from '../engine/model/modelutils.js';

import * as THREE from 'three';

// Directions of the rotation buttons, relative to the screen: the arrows tell where the side of the model facing the
// viewer moves, the last two turn the model in the plane of the screen.
export const RotationDirection =
{
    Up : 'up',
    Down : 'down',
    Left : 'left',
    Right : 'right',
    CounterClockwise : 'counterclockwise',
    Clockwise : 'clockwise'
};

// Directions of the move buttons, relative to the screen.
export const MoveDirection =
{
    Up : 'up',
    Down : 'down',
    Left : 'left',
    Right : 'right',
    Towards : 'towards',
    Away : 'away'
};

// Right, up and towards the viewer axes of the screen of the camera (world coordinates).
function GetScreenAxes (camera)
{
    let ToVector = (coord) => new THREE.Vector3 (coord.x, coord.y, coord.z);
    let viewDirection = ToVector (camera.center).sub (ToVector (camera.eye)).normalize ();
    let screenRight = new THREE.Vector3 ().crossVectors (viewDirection, ToVector (camera.up));
    if (screenRight.lengthSq () < 1.0e-12) {
        // the camera looks along its up vector: any direction perpendicular to the view will do
        let other = (Math.abs (viewDirection.x) < 0.9 ? new THREE.Vector3 (1.0, 0.0, 0.0) : new THREE.Vector3 (0.0, 1.0, 0.0));
        screenRight.crossVectors (viewDirection, other);
    }
    screenRight.normalize ();
    let screenUp = new THREE.Vector3 ().crossVectors (screenRight, viewDirection);
    let towardsViewer = viewDirection.clone ().negate ();
    return { right : screenRight, up : screenUp, towards : towardsViewer };
}

// Center of the bounding box of the model in the coordinates of its root node (before the root node transformation).
function GetRootCenter (model)
{
    let rootNode = model.GetRootNode ();
    let rootTransformation = rootNode.GetTransformation ();
    rootNode.SetTransformation (new Transformation ());
    let boundingBox = GetBoundingBox (model);
    rootNode.SetTransformation (rootTransformation);
    if (boundingBox === null) {
        return new THREE.Vector3 (0.0, 0.0, 0.0);
    }
    return new THREE.Vector3 (
        (boundingBox.min.x + boundingBox.max.x) / 2.0,
        (boundingBox.min.y + boundingBox.max.y) / 2.0,
        (boundingBox.min.z + boundingBox.max.z) / 2.0
    );
}

// Rotation and move of the model data: the model rotates around its center (the center of the loaded model, moved
// with it) and then it is moved. Both are stored in the transformation of the root node of the model, so the model
// data, the dental tools and the exporters see the transformed model. The displayed object is built in the
// coordinates of the root node, and the converter puts the root node transformation on the main three.js object
// together with the rotation of the model loader: the displayed transformation lives in a node between the main
// object and its children, so the main object keeps converting the model to world coordinates as before.
export class ModelRotation
{
    constructor (model, mainObject)
    {
        // rotation and move relative to the loaded file, in the coordinates of the root node
        this.rotation = new THREE.Quaternion ();
        this.translation = new THREE.Vector3 (0.0, 0.0, 0.0);
        // part of the transformation that is already in the vertices of the model (the arch split copies transformed
        // vertices)
        this.bakedMatrix = new THREE.Matrix4 ();
        // the center of the loaded model, it stays the rotation center for the arch split model too
        this.center = GetRootCenter (model);
        this.model = null;
        this.rootTransformation = null;
        this.mainObject = null;
        this.node = null;
        this.SetModel (model, mainObject);
    }

    // Whole transformation relative to the loaded file (root node coordinates): rotation around the center, then move.
    GetMatrix ()
    {
        let matrix = new THREE.Matrix4 ().makeTranslation (this.translation.x + this.center.x, this.translation.y + this.center.y, this.translation.z + this.center.z);
        matrix.multiply (new THREE.Matrix4 ().makeRotationFromQuaternion (this.rotation));
        matrix.multiply (new THREE.Matrix4 ().makeTranslation (-this.center.x, -this.center.y, -this.center.z));
        return matrix;
    }

    // Rotation and move as plain numbers, to store them (see session.js).
    GetState ()
    {
        return {
            rotation : this.rotation.toArray (),
            translation : this.translation.toArray ()
        };
    }

    // Brings back a rotation and a move returned by GetState.
    SetState (state)
    {
        this.rotation.fromArray (state.rotation);
        this.translation.fromArray (state.translation);
        this.Apply ();
    }

    // Continues with a model whose vertices already contain bakedMatrix (the arch split model, made when the
    // transformation was bakedMatrix, see GetMatrix) and with its three.js object.
    ReplaceModel (model, mainObject, bakedMatrix)
    {
        this.bakedMatrix.copy (bakedMatrix);
        this.SetModel (model, mainObject);
    }

    // Moves the model by the distance (model units) along an axis of the screen of the camera.
    Move (camera, direction, distance)
    {
        let axes = GetScreenAxes (camera);
        let vector = null;
        if (direction === MoveDirection.Up) {
            vector = axes.up;
        } else if (direction === MoveDirection.Down) {
            vector = axes.up.negate ();
        } else if (direction === MoveDirection.Left) {
            vector = axes.right.negate ();
        } else if (direction === MoveDirection.Right) {
            vector = axes.right;
        } else if (direction === MoveDirection.Towards) {
            vector = axes.towards;
        } else if (direction === MoveDirection.Away) {
            vector = axes.towards.negate ();
        }
        if (vector === null) {
            return;
        }
        // the vector is in world coordinates: the main object rotates the root node coordinates to the world
        vector.applyQuaternion (this.mainObject.quaternion.clone ().invert ());
        this.translation.addScaledVector (vector, distance);
        this.Apply ();
    }

    // Rotates the model by the angle (degrees) around an axis of the screen of the camera.
    Rotate (camera, direction, angle)
    {
        let axes = GetScreenAxes (camera);
        let screenRight = axes.right;
        let screenUp = axes.up;
        let towardsViewer = axes.towards;

        // right-handed rotations: a positive angle around the screen right axis moves the side facing the viewer down,
        // around the screen up axis it moves it to the right, around the axis towards the viewer it turns the model
        // counterclockwise
        let axis = null;
        let sign = 1.0;
        if (direction === RotationDirection.Up) {
            axis = screenRight;
            sign = -1.0;
        } else if (direction === RotationDirection.Down) {
            axis = screenRight;
        } else if (direction === RotationDirection.Left) {
            axis = screenUp;
            sign = -1.0;
        } else if (direction === RotationDirection.Right) {
            axis = screenUp;
        } else if (direction === RotationDirection.CounterClockwise) {
            axis = towardsViewer;
        } else if (direction === RotationDirection.Clockwise) {
            axis = towardsViewer;
            sign = -1.0;
        }
        if (axis === null) {
            return;
        }

        // the axis is in world coordinates: the main object rotates the root node coordinates to the world
        axis.applyQuaternion (this.mainObject.quaternion.clone ().invert ()).normalize ();
        let step = new THREE.Quaternion ().setFromAxisAngle (axis, sign * THREE.MathUtils.degToRad (angle));
        this.rotation.premultiply (step).normalize ();
        this.Apply ();
    }

    // Back to the orientation of the loaded file, the move stays.
    Reset ()
    {
        this.rotation.identity ();
        this.Apply ();
    }

    // Back to the position of the loaded file, the rotation stays.
    ResetMove ()
    {
        this.translation.set (0.0, 0.0, 0.0);
        this.Apply ();
    }

    SetModel (model, mainObject)
    {
        this.model = model;
        this.rootTransformation = model.GetRootNode ().GetTransformation ().Clone ();
        this.mainObject = mainObject;
        // the converted nodes move under the rotation node
        this.node = new THREE.Object3D ();
        while (mainObject.children.length > 0) {
            this.node.add (mainObject.children[0]);
        }
        mainObject.add (this.node);
        this.Apply ();
    }

    // Puts the transformation that is not in the vertices yet into the root node of the model and into the rotation
    // node.
    Apply ()
    {
        let matrix = this.GetMatrix ().multiply (this.bakedMatrix.clone ().invert ());
        matrix.decompose (this.node.position, this.node.quaternion, this.node.scale);
        // the transformation comes before the root node transformation, like in the displayed object (the engine and
        // three.js store the matrices with the same layout)
        let transformation = new Transformation (new Matrix (matrix.toArray ()));
        transformation.Append (this.rootTransformation);
        this.model.GetRootNode ().SetTransformation (transformation);
    }
}
