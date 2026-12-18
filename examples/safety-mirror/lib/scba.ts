/**
 * SCBA AI try-on configuration.
 *
 * Each item has one or more VIEWS (front / side / back). Every view is its own clean reference
 * image plus its own prompt, because Decart takes a single reference image at a time and a
 * back-mounted cylinder can only be described correctly from the angle where it is visible.
 * Images live in public/scba/.
 */
export type ScbaView = "front" | "side" | "back";
export type ScbaLook = { image: string; prompt: string };
export type ScbaItem = {
  id: string;
  label: string;
  thumb: string; // card thumbnail
  views: Partial<Record<ScbaView, ScbaLook>>;
};

export const SCBA_VIEW_ORDER: ScbaView[] = ["front", "side", "back"];

/** Length of one fitting session. The client stops at this time; the server token caps the session 15 s later. */
export const SCBA_SESSION_SECONDS = 90;

const KEEP = "Keep the person's face, pose and the background exactly as they are.";
const KEEP_CLOTHES = "Keep the person's own clothing, face shape, pose and the background exactly as they are.";

const TURNOUT =
  "Change the clothing to a red-orange firefighter turnout jacket and trousers with yellow and silver " +
  "reflective bands on the sleeves, hem and legs";

export const SCBA_ITEMS: ScbaItem[] = [
  {
    id: "turnout-scba",
    label: "Turnout gear + SCBA",
    thumb: "/scba/turnout-front.jpg",
    views: {
      front: {
        image: "/scba/turnout-front.jpg",
        prompt:
          TURNOUT + ", a high collar and black knee pads. Add black SCBA shoulder straps over both shoulders, " +
          "a black chest strap and waist belt, and a pressure gauge with a black hose at the chest. The air " +
          "cylinder is on the back and is not visible from the front: do not add any cylinder in front of the " +
          "body. " + KEEP,
      },
      side: {
        image: "/scba/turnout-side.jpg",
        prompt:
          TURNOUT + ". Add exactly one yellow air cylinder with a black bottom and a green and white label, " +
          "held upright on the back by a black strap on a black harness frame, with a black hose running over " +
          "the shoulder to the front. Do not add a second cylinder. " + KEEP,
      },
      back: {
        image: "/scba/turnout-back.jpg",
        prompt:
          TURNOUT + ". Add exactly one yellow air cylinder with a black bottom and a green and white label, " +
          "centred on the back and held by a black strap on a black harness with shoulder straps. Do not add a " +
          "second cylinder. " + KEEP,
      },
    },
  },
  {
    id: "scba-set",
    label: "SCBA set (mask + harness + cylinder)",
    thumb: "/scba/scba-set-front.jpg",
    views: {
      front: {
        image: "/scba/scba-set-front.jpg",
        prompt:
          "Add a black full-face respirator mask with a wide clear visor and a green and red regulator " +
          "connector at the mouth, a black harness with chest and waist buckles, and a black hose with a " +
          "pressure gauge on the left side. The yellow air cylinder is on the back and is not visible from the " +
          "front: do not add any cylinder in front of the chest. " + KEEP_CLOTHES,
      },
      side: {
        image: "/scba/scba-set-side.jpg",
        prompt:
          "Add a black full-face respirator mask and a black harness frame with exactly one yellow air " +
          "cylinder with a black bottom and a green and white label, held upright on the back by a black " +
          "strap, with a black hose running from the back to the mask. Do not add a second cylinder. " +
          KEEP_CLOTHES,
      },
      back: {
        image: "/scba/scba-set-back.jpg",
        prompt:
          "Add a black harness with shoulder straps on the back with exactly one yellow air cylinder with a " +
          "black bottom and a green and white label, centred and held by a black strap, and a black mask " +
          "head harness on the head. Do not add a second cylinder. " + KEEP_CLOTHES,
      },
    },
  },
  {
    id: "mask-yellow",
    label: "Full-face mask (yellow)",
    thumb: "/scba/mask-yellow.jpg",
    views: {
      front: {
        image: "/scba/mask-yellow.jpg",
        prompt:
          "Add a full-face respirator mask worn over the face, covering the eyes, nose, mouth and chin. " +
          "It has a rigid yellow frame, a large wide clear visor, a black ribbed round connector at the " +
          "front below the mouth, a round yellow cap on the right cheek and black head straps around the " +
          "head. Do not add any other headwear. " + KEEP_CLOTHES,
      },
    },
  },
  {
    id: "mask-vision3",
    label: "Full-face mask (Vision 3)",
    thumb: "/scba/mask-vision3.jpg",
    views: {
      front: {
        image: "/scba/mask-vision3.jpg",
        prompt:
          "Add a black full-face respirator mask worn over the face, covering the eyes, nose, mouth and chin. " +
          "It has a very wide clear visor, a black rubber frame, a grey round speaking vent at the lower " +
          "centre, a round filter port on the right cheek and black head straps with buckles. " +
          "Do not add any other headwear. " + KEEP_CLOTHES,
      },
    },
  },
  {
    id: "mask-black",
    label: "Full-face mask (black)",
    thumb: "/scba/mask-fullface-black.jpg",
    views: {
      front: {
        image: "/scba/mask-fullface-black.jpg",
        prompt:
          "Add a black full-face respirator mask worn over the face, covering the eyes, nose, mouth and chin. " +
          "It has a large curved clear visor, a black rubber body, a black perforated speech vent at the " +
          "lower left, two round connectors at the lower front and black head straps with buckles. " +
          "Do not add any other headwear. " + KEEP_CLOTHES,
      },
    },
  },
  {
    id: "scba-cylinder",
    label: "Cylinder + harness (green)",
    thumb: "/scba/scba-cylinder.jpg",
    views: {
      front: {
        image: "/scba/scba-cylinder.jpg",
        prompt:
          "Add exactly one breathing apparatus backpack: a single pale green-grey air cylinder standing " +
          "upright on the person's back, held by a black strap on a black harness frame, with black padded " +
          "shoulder straps over both shoulders. The cylinder is only visible when the person turns sideways " +
          "or away from the camera. When the person faces the camera, show only the shoulder straps and no " +
          "cylinder in front of the body. Do not add a second cylinder, a mask or any headwear. " + KEEP_CLOTHES,
      },
    },
  },
];

export const SCBA_CHECKLIST = [
  "Inspect the cylinder pressure gauge and the mask seal before use",
  "Don the harness over both shoulders and fasten the chest and waist straps",
  "Check that the cylinder sits centred and secure on the back",
  "Fit the full-face mask: chin first, then pull the head straps evenly",
  "Check mask seal and the regulator connection",
  "Turn slowly to review the front, side and rear fit",
];