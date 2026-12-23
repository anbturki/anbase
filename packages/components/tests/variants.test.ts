import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { BUTTON_PADDING_CLASSES, FIELD_PADDING_CLASSES } from "@anbase/ui";
import {
  CHECKBOX_ICON_CLASSES,
  CHECKBOX_SIZE_CLASSES,
  COMPONENT_SIZES,
  CONTROL_ICON_CLASSES,
  CONTROL_PADDING_FAMILIES,
  controlSizeVariantMap,
  FIELD_VARIANT_CLASSES,
  FIELD_VARIANTS,
  ROUNDED_STEPS,
  roundedClassName,
  roundedVariantMap,
  SWITCH_THUMB_CLASSES,
  SWITCH_TRACK_CLASSES,
  squareControlClassName,
  textareaSizeVariantMap,
} from "../src/lib/variants";

describe("roundedClassName", () => {
  test("maps the token scale steps through @anbase/ui's radiusClassName", () => {
    expect(roundedClassName("lg")).toBe("rounded-lg");
    expect(roundedClassName("2xl")).toBe("rounded-2xl");
  });

  test("maps the two ends the token scale does not cover", () => {
    expect(roundedClassName("none")).toBe("rounded-none");
    expect(roundedClassName("full")).toBe("rounded-full");
  });
});

describe("roundedVariantMap", () => {
  test("has one entry per rounded step", () => {
    const map = roundedVariantMap();
    for (const step of ROUNDED_STEPS) {
      expect(map[step]).toBe(roundedClassName(step));
    }
  });
});

describe("FIELD_VARIANT_CLASSES", () => {
  test("has one class string per field variant", () => {
    for (const variant of FIELD_VARIANTS) {
      expect(FIELD_VARIANT_CLASSES[variant].length).toBeGreaterThan(0);
    }
  });
});

describe("COMPONENT_SIZES", () => {
  test("is the shared xs/sm/md/lg scale", () => {
    expect(COMPONENT_SIZES).toEqual(["xs", "sm", "md", "lg"]);
  });
});

describe("controlSizeVariantMap", () => {
  test("covers every size for every padding family", () => {
    for (const family of CONTROL_PADDING_FAMILIES) {
      const map = controlSizeVariantMap(family);
      for (const size of COMPONENT_SIZES) {
        expect(map[size].length).toBeGreaterThan(0);
      }
    }
  });

  test("the families differ only in which padding token they pull", () => {
    const button = controlSizeVariantMap("button");
    const field = controlSizeVariantMap("field");
    for (const size of COMPONENT_SIZES) {
      expect(button[size]).toInclude(BUTTON_PADDING_CLASSES[size]);
      expect(field[size]).toInclude(FIELD_PADDING_CLASSES[size]);
      expect(button[size].replace(BUTTON_PADDING_CLASSES[size], "")).toBe(
        field[size].replace(FIELD_PADDING_CLASSES[size], ""),
      );
    }
  });

  test("every size resolves to its own height token", () => {
    const map = controlSizeVariantMap("button");
    for (const size of COMPONENT_SIZES) {
      expect(map[size]).toInclude(`--control-height-${size}`);
    }
  });

  // Without this the control shrinks and its icon does not, so a smaller size
  // prop makes the proportion worse - a bare lucide icon stays 24px inside a
  // 28px button.
  test("every size scales the icon inside the control, not just the control", () => {
    for (const family of CONTROL_PADDING_FAMILIES) {
      const map = controlSizeVariantMap(family);
      for (const size of COMPONENT_SIZES) {
        expect(map[size]).toInclude(`--control-icon-${size}`);
      }
    }
  });

  // The guard is what makes this safe to add to an existing control family:
  // a call site already handing in a sized icon keeps winning.
  test("the icon rule declines to apply to an already-sized icon", () => {
    for (const size of COMPONENT_SIZES) {
      expect(CONTROL_ICON_CLASSES[size]).toInclude(":not([class*='size-'])");
    }
  });
});

describe("per-component size maps", () => {
  test("each map has an entry for every size", () => {
    const maps = [
      CHECKBOX_SIZE_CLASSES,
      CHECKBOX_ICON_CLASSES,
      SWITCH_TRACK_CLASSES,
      SWITCH_THUMB_CLASSES,
      textareaSizeVariantMap(),
    ];
    for (const map of maps) {
      for (const size of COMPONENT_SIZES) {
        expect(map[size].length).toBeGreaterThan(0);
      }
    }
  });

  test("the switch thumb travels exactly its own width", () => {
    for (const size of COMPONENT_SIZES) {
      expect(SWITCH_THUMB_CLASSES[size]).toInclude(
        `size-(--switch-thumb-${size})`,
      );
      expect(SWITCH_THUMB_CLASSES[size]).toInclude(
        `data-[state=checked]:translate-x-(--switch-thumb-${size})`,
      );
    }
  });

  test("squareControlClassName drops horizontal padding", () => {
    for (const size of COMPONENT_SIZES) {
      expect(squareControlClassName(size)).toInclude("p-0");
      expect(squareControlClassName(size)).not.toInclude("px-(");
    }
  });
});

describe("class composition safety", () => {
  /**
   * A class assembled from a variant prefix plus an interpolated constant
   * (`[&_tr]:${X}`) never appears whole in the bundle, so Tailwind never
   * generates it and the utility silently does nothing. Interpolating a
   * COMPLETE class is fine; prefixing one is not.
   */
  test("no source file builds a class by prefixing an interpolation", () => {
    const roots = [
      new URL("../src/", import.meta.url),
      new URL("../../table/src/", import.meta.url),
      new URL("../../forms/src/", import.meta.url),
    ];
    const offenders: string[] = [];
    for (const root of roots) {
      for (const entry of readdirSync(root, {
        recursive: true,
        encoding: "utf8",
      })) {
        if (!/\.tsx?$/.test(entry)) {
          continue;
        }
        const file = new URL(entry, root);
        for (const [index, line] of readFileSync(file, "utf8")
          .split("\n")
          .entries()) {
          if (line.includes(":${")) {
            offenders.push(`${entry}:${index + 1}`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
