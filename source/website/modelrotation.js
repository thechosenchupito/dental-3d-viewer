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

// Rotation of the model data around the center of the loaded model.
// The rotation is stored in the transformation of the root node of the model, so the model data, the dental tools and
// the exporters see the rotated model. The displayed object is built in the coordinates of the root node, and the
// converter puts the root node transformation on the main three.js object together with the rotation of the model
// loader: the displayed rotation lives in a node between the main object and its children, so the main object keeps
// converting the model to world coordinates as before.
export class ModelRotation
{
    constructor (model, mainObject)
    {
        // rotation relative to the loaded file, in the coordinates of the root node
        this.rotation = new THREE.Quaternion ();
        // part of the rotation that is already in the vertices of the model (the arch split copies rotated vertices)
        this.bakedRotation = new THREE.Quaternion ();
        // the center of the loaded model, it stays the rotation center for the arch split model too
        this.center = GetRootCenter (model);
        this.model = null;
        this.rootTransformation = null;
        this.mainObject = null;
        this.node = null;
        this.SetModel (model, mainObject);
    }

    GetRotation ()
    {
        return this.rotation.clone ();
    }

    // Continues with a model whose vertices already contain bakedRotation (the arch split model, made when the
    // rotation was bakedRotation) and with its three.js object.
    ReplaceModel (model, mainObject, bakedRotation)
    {
        this.bakedRotation.copy (bakedRotation);
        this.SetModel (model, mainObject);
    }

    // Rotates the model by the angle (degrees) around an axis of the screen of the camera.
    Rotate (camera, direction, angle)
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

    // Back to the orientation of the loaded file.
    Reset ()
    {
        this.rotation.identity ();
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

    // Puts the rotation that is not in the vertices yet into the root node of the model and into the rotation node.
    Apply ()
    {
        let missingRotation = this.rotation.clone ().multiply (this.bakedRotation.clone ().invert ());
        let matrix = new THREE.Matrix4 ().makeTranslation (this.center.x, this.center.y, this.center.z);
        matrix.multiply (new THREE.Matrix4 ().makeRotationFromQuaternion (missingRotation));
        matrix.multiply (new THREE.Matrix4 ().makeTranslation (-this.center.x, -this.center.y, -this.center.z));
        matrix.decompose (this.node.position, this.node.quaternion, this.node.scale);
        // the rotation comes before the root node transformation, like in the displayed object (the engine and
        // three.js store the matrices with the same layout)
        let transformation = new Transformation (new Matrix (matrix.toArray ()));
        transformation.Append (this.rootTransformation);
        this.model.GetRootNode ().SetTransformation (transformation);
    }
}
