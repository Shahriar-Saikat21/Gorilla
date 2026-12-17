import { describe, expect, it } from "vitest";
import { openRefusal, webAddress } from "../src/main/open-target";

describe("open a website", () => {
  it("opens web addresses, bare or full", () => {
    expect(webAddress("facebook.com")).toBe("https://facebook.com/");
    expect(webAddress("www.youtube.com/feed")).toBe("https://www.youtube.com/feed");
    expect(webAddress("https://mail.google.com/mail/u/0")).toBe("https://mail.google.com/mail/u/0");
    expect(webAddress("mailto:someone@example.com?subject=Hi")).toBe("mailto:someone@example.com?subject=Hi");
  });

  it("leaves apps, files and odd links alone", () => {
    for (const t of ["Facebook", "Paint", "notes.txt", "setup.exe", "report.pdf", "Microsoft Edge", "C:\\\\Users", "javascript:alert(1)", "https://user:pw@example.com"]) {
      expect(webAddress(t)).toBeNull();
    }
  });

  it("refuses links that run code or open local files", () => {
    expect(openRefusal("facebook.com")).toBeNull();
    expect(openRefusal("data:text/html,hi")).not.toBeNull();
    expect(openRefusal("vbscript:x")).not.toBeNull();
    expect(openRefusal("C:\\\\Users\\\\me\\\\Downloads")).toBeNull();
  });
});
