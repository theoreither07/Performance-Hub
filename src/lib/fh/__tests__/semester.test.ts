import { describe, expect, it } from "vitest";
import { semesterInfo, semesterOf } from "../semester";

describe("semesterOf", () => {
  it("ordnet Daten dem richtigen Semester zu", () => {
    expect(semesterOf(new Date(2026, 8, 4))).toBe(1);   // Sep 26
    expect(semesterOf(new Date(2027, 0, 26))).toBe(1);  // Jan 27
    expect(semesterOf(new Date(2027, 1, 20))).toBe(1);  // Feb 27
    expect(semesterOf(new Date(2027, 2, 2))).toBe(2);   // Mar 27
    expect(semesterOf(new Date(2027, 9, 1))).toBe(3);   // Okt 27
    expect(semesterOf(new Date(2031, 0, 1))).toBe(6);   // gedeckelt
    expect(semesterOf(new Date(2025, 0, 1))).toBe(1);
  });
  it("benennt die Semester", () => {
    expect(semesterInfo(1).label).toBe("WS 26/27");
    expect(semesterInfo(2).label).toBe("SS 27");
    expect(semesterInfo(6).title).toBe("6. Semester + Bachelorarbeit");
  });
});
