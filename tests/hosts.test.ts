import { expect, test } from "vitest";
import { validateStudyUrl } from "../src/lib/osf";

const cases: Array<[string, boolean]> = [
  ["https://example.org/study.osf.json", true],
  ["https://10ofthose.com/study.osf.json", true],
  ["https://100fold.church/study.osf.json", true],
  ["https://8.8.8.8/study.osf.json", true],
  ["https://11.0.0.1/study.osf.json", true],
  ["https://172.15.5.5/study.osf.json", true],
  ["https://172.32.0.1/study.osf.json", true],
  ["https://192.169.1.1/study.osf.json", true],
  ["https://[2001:4860:4860::8888]/study.osf.json", true],
  ["https://[::ffff:8.8.8.8]/study.osf.json", true],
  ["http://example.org/study.osf.json", false],
  ["https://localhost/study.osf.json", false],
  ["https://printer.local/study.osf.json", false],
  ["https://127.0.0.1/study.osf.json", false],
  ["https://127.255.255.255/study.osf.json", false],
  ["https://10.1.2.3/study.osf.json", false],
  ["https://10.255.0.1/study.osf.json", false],
  ["https://172.16.0.1/study.osf.json", false],
  ["https://172.20.1.1/study.osf.json", false],
  ["https://172.31.255.255/study.osf.json", false],
  ["https://192.168.1.1/study.osf.json", false],
  ["https://169.254.169.254/study.osf.json", false],
  ["https://0.0.0.0/study.osf.json", false],
  ["https://[::1]/study.osf.json", false],
  ["https://[fc00::1]/study.osf.json", false],
  ["https://[fd12:3456::1]/study.osf.json", false],
  ["https://[fe80::1]/study.osf.json", false],
  ["https://[::ffff:127.0.0.1]/study.osf.json", false],
  ["https://[::ffff:10.1.2.3]/study.osf.json", false],
  ["https://[::ffff:192.168.0.1]/study.osf.json", false],
  ["https://100.63.255.255/study.osf.json", true],
  ["https://100.128.0.1/study.osf.json", true],
  ["https://100.64.0.0/study.osf.json", false],
  ["https://100.64.0.1/study.osf.json", false],
  ["https://100.127.255.255/study.osf.json", false],
  ["https://[::]/study.osf.json", false],
  ["https://[::ffff:100.64.1.1]/study.osf.json", false],
  ["https://intranet/study.osf.json", false],
  ["https://files.internal/study.osf.json", false],
  ["https://nas.lan/study.osf.json", false],
  ["https://printer.lan/study.osf.json", false],
];

test("study URLs allow public digit-leading names and block private ranges", () => {
  for (const [url, allowed] of cases) {
    if (allowed) {
      expect(() => validateStudyUrl(url), url).not.toThrow();
    } else {
      expect(() => validateStudyUrl(url), url).toThrow();
    }
  }
});
