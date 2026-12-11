import {
  FaceLandmarker,
  FilesetResolver
} from "@mediapipe/tasks-vision";

import * as ort from "onnxruntime-web";

let faceModel = null;
let fatigueModel = null;
let phoneModel = null;

let blinkCount = 0;
let yawnCount = 0;

let closedStart = null;
let yawnStart = null;
let awayStart = null;
let droopStart = null;

let yawnRegistered = false;
let normalYaw = null;
let normalPitch = null;

let lastPhoneCheck = 0;
let phoneDetected = false;
let phoneBoxes = [];
let initialization = null;

const LEFT_EYE = [362, 385, 387, 263, 373, 380];
const RIGHT_EYE = [33, 160, 158, 133, 153, 144];

const phoneCanvas = document.createElement("canvas");

phoneCanvas.width = 320;
phoneCanvas.height = 320;

const phoneContext = phoneCanvas.getContext("2d");

export function initializeDetector() {
  if (!initialization) initialization = loadModels().catch(err => { initialization = null; throw err; });
  return initialization;
}

async function loadModels() {

  const vision = await FilesetResolver.forVisionTasks(
    "/mediapipe-wasm"
  );

  faceModel = await FaceLandmarker.createFromOptions(
    vision,
    {
      baseOptions: {
        modelAssetPath: "/face_landmarker.task",
        delegate: "CPU"
      },

      runningMode: "VIDEO",
      numFaces: 1,

      outputFacialTransformationMatrixes: true,

      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5
    }
  );

  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = "/ort-wasm/";

  fatigueModel = await ort.InferenceSession.create(
    "/driveguard_model.onnx",
    { executionProviders: ["wasm"] }
  );

  phoneModel = await ort.InferenceSession.create(
    "/yolo11n.onnx",
    { executionProviders: ["wasm"] }
  );

  console.log("DriveGuard AI models loaded successfully");

  resetDetector();
}

function distance(a, b) {

  return Math.hypot(a.x - b.x, a.y - b.y);
}

function calculateEAR(points, indices) {

  const p = indices.map(i => points[i]);

  const denominator = 2 * distance(p[0], p[3]);
  if (denominator < 1e-6) return 0;
  return (
    distance(p[1], p[5]) +
    distance(p[2], p[4])
  ) / denominator;
}

function calculateMAR(points) {

  const vertical = (
    distance(points[81], points[178]) +
    distance(points[13], points[14]) +
    distance(points[311], points[402])
  ) / 3;

  const horizontal = distance(
    points[61],
    points[291]
  );

  return horizontal > 0
    ? vertical / horizontal
    : 0;
}

function calculateHeadPose(matrix) {

  if (!matrix) {
    return { pitch: 0, yaw: 0, roll: 0 };
  }

  const m = matrix.data;

  const degrees = 180 / Math.PI;

  const pitch = Math.atan2(
    m[9], m[10]
  ) * degrees;

  const yaw = Math.asin(
    Math.max(-1, Math.min(1, -m[8]))
  ) * degrees;

  const roll = Math.atan2(
    m[4], m[0]
  ) * degrees;

  return { pitch, yaw, roll };
}

function angleDifference(a, b) {

  return ((a - b + 540) % 360) - 180;
}

async function predictFatigue(features) {

  const tensor = new ort.Tensor(
    "float32",
    Float32Array.from(features),
    [1, features.length]
  );

  const result = await fatigueModel.run({
    [fatigueModel.inputNames[0]]: tensor
  });

  const label = result[
    fatigueModel.outputNames[0]
  ].data[0];

  return Number(label);
}

async function detectPhone(video) {

  phoneContext.fillStyle = "#727272";

  phoneContext.fillRect(0, 0, 320, 320);

  const scale = Math.min(
    320 / video.videoWidth,
    320 / video.videoHeight
  );

  const width = video.videoWidth * scale;
  const height = video.videoHeight * scale;

  phoneContext.drawImage(
    video,
    (320 - width) / 2,
    (320 - height) / 2,
    width,
    height
  );

  const pixels = phoneContext.getImageData(
    0, 0, 320, 320
  ).data;

  const size = 320 * 320;

  const input = new Float32Array(size * 3);

  for (let i = 0; i < size; i++) {

    input[i] = pixels[i * 4] / 255;

    input[i + size] =
      pixels[i * 4 + 1] / 255;

    input[i + size * 2] =
      pixels[i * 4 + 2] / 255;
  }

  const tensor = new ort.Tensor(
    "float32",
    input,
    [1, 3, 320, 320]
  );

  const output = await phoneModel.run({
    [phoneModel.inputNames[0]]: tensor
  });

  const prediction = output[
    phoneModel.outputNames[0]
  ];

  const values = prediction.data;
  const dimensions = prediction.dims;

  if (
    dimensions.length !== 3 ||
    dimensions[1] !== 84
  ) {
    throw new Error(
      "Unexpected YOLO output format"
    );
  }

  const boxes = dimensions[2];

  const candidates = [];
  const clamp = (v, max) => Math.max(0, Math.min(max, v));
  for (let i = 0; i < boxes; i++) {
    const score = values[(4 + 67) * boxes + i];
    if (score <= 0.35) continue;
    let best = 0;
    for (let c = 0; c < 80; c++) best = Math.max(best, values[(4 + c) * boxes + i]);
    if (score < best) continue;
    const cx = values[i], cy = values[boxes + i];
    const w = values[2 * boxes + i], h = values[3 * boxes + i];
    const ox = (320 - width) / 2, oy = (320 - height) / 2;
    const box = [clamp((cx-w/2-ox)/scale, video.videoWidth), clamp((cy-h/2-oy)/scale, video.videoHeight), clamp((cx+w/2-ox)/scale, video.videoWidth), clamp((cy+h/2-oy)/scale, video.videoHeight)];
    if (box[2] > box[0] && box[3] > box[1]) candidates.push({box, score});
  }
  candidates.sort((a,b) => b.score-a.score);
  const selected = [];
  function iou(a,b) {
    const intersection = Math.max(0, Math.min(a[2],b[2])-Math.max(a[0],b[0])) * Math.max(0, Math.min(a[3],b[3])-Math.max(a[1],b[1]));
    return intersection / ((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-intersection || 1);
  }
  for (const item of candidates) if (!selected.some(box => iou(box,item.box)>0.45)) selected.push(item.box);
  return selected;
}

export function resetDetector() {

  blinkCount = 0;
  yawnCount = 0;

  closedStart = null;
  yawnStart = null;
  awayStart = null;
  droopStart = null;

  normalYaw = null;
  normalPitch = null;

  yawnRegistered = false;
  phoneDetected = false;
  phoneBoxes = [];
  lastPhoneCheck = 0;
}

export async function detectFrame(video) {

  if (
    !faceModel ||
    !fatigueModel ||
    !phoneModel
  ) {
    throw new Error("AI models are not loaded");
  }

  const now = performance.now();

  const result = faceModel.detectForVideo(
    video,
    now
  );

  const warnings = [];

  let ear = 0;
  let mar = 0;
  let pitchDiff = 0;
  let yawDiff = 0;

  let facePoints = [];
  let prediction = 0;

  const hasFace =
    result.faceLandmarks.length > 0;

  if (hasFace) {

    const landmarks =
      result.faceLandmarks[0];

    const points = landmarks.map(p => ({
      x: p.x * video.videoWidth,
      y: p.y * video.videoHeight
    }));

    facePoints = landmarks.map(p => [p.x, p.y]);

    const leftEAR = calculateEAR(
      points, LEFT_EYE
    );

    const rightEAR = calculateEAR(
      points, RIGHT_EYE
    );

    ear = (leftEAR + rightEAR) / 2;

    mar = calculateMAR(points);

    const pose = calculateHeadPose(
      result.facialTransformationMatrixes?.[0]
    );

    if (normalYaw === null) {
      normalYaw = pose.yaw;
    }

    if (normalPitch === null) {
      normalPitch = pose.pitch;
    }

    yawDiff = angleDifference(
      pose.yaw,
      normalYaw
    );

    pitchDiff = angleDifference(
      pose.pitch,
      normalPitch
    );

    // Eye closure detection

    if (ear < 0.20) {

      if (closedStart === null) {
        closedStart = now;
      }

      if (now - closedStart >= 500) {
        warnings.push("EYES CLOSED");
      }

    } else if (ear > 0.23) {

      if (closedStart !== null) {

        const duration = now - closedStart;

        if (duration >= 50 && duration < 500) {
          blinkCount++;
        }
      }

      closedStart = null;
    }

    // Yawning detection

    if (mar > 0.25) {

      if (yawnStart === null) {
        yawnStart = now;
      }

      if (now - yawnStart >= 700) {

        warnings.push("YAWNING");

        if (!yawnRegistered) {

          yawnCount++;
          yawnRegistered = true;
        }
      }

    } else {

      yawnStart = null;
      yawnRegistered = false;
    }

    // Looking away detection

    if (Math.abs(yawDiff) > 15) {

      if (awayStart === null) {
        awayStart = now;
      }

    } else if (Math.abs(yawDiff) < 8) {

      awayStart = null;
    }

    if (
      awayStart !== null &&
      now - awayStart >= 300
    ) {

      warnings.push("LOOKING AWAY");
    }

    // Head movement detection

    if (Math.abs(pitchDiff) > 20) {

      if (droopStart === null) {
        droopStart = now;
      }

      if (now - droopStart >= 700) {

        warnings.push("HEAD TILTED");
      }

    } else {

      droopStart = null;
    }

    // Random Forest prediction

    prediction = await predictFatigue([
      leftEAR,
      rightEAR,
      ear,
      mar,
      pose.pitch,
      pose.yaw,
      pose.roll
    ]);

  } else {

    closedStart = null;
    yawnStart = null;
    awayStart = null;
    droopStart = null;
    yawnRegistered = false;
  }

  // Mobile phone detection

  if (now - lastPhoneCheck >= 500) {

    phoneBoxes = await detectPhone(video);
    phoneDetected = phoneBoxes.length > 0;

    lastPhoneCheck = now;
  }

  if (phoneDetected) {

    warnings.push("MOBILE PHONE");
  }

  return {

    status: warnings.length
      ? "WARNING"
      : !hasFace
        ? "NO FACE"
        : prediction === 1
          ? "FATIGUE"
          : "ACTIVE",

    detection: warnings.length
      ? warnings[0]
      : "NORMAL",

    blink_count: blinkCount,

    yawn_count: yawnCount,

    ear: Number(ear.toFixed(2)),

    mar: Number(mar.toFixed(2)),

    pitch: Number(pitchDiff.toFixed(2)),

    yaw: Number(yawDiff.toFixed(2)),

    phone_detected: phoneDetected,

    phone_boxes: phoneBoxes,

    face_points: facePoints,

    frame_width: video.videoWidth,

    frame_height: video.videoHeight,

    warnings: warnings,

    alarm: warnings.length > 0
  };
}