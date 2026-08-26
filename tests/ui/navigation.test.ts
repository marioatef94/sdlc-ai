import { describe, expect, it } from "../test-api.js";
import {
  JourneyCancelledError,
  JourneyRestartError,
  NavigationJourney,
  promptWithNavigation,
  requestBack,
} from "../../src/ui/navigation.js";

describe("interactive journey navigation", () => {
  it("returns one logical step and restores the previous value", async () => {
    const journey = new NavigationJourney(async () => false);
    let pass = 0;
    let restored: string | undefined;

    while (true) {
      journey.beginPass();
      pass += 1;
      try {
        const namespace = await journey.ask("namespace", async (previous) => {
          restored = previous;
          return pass === 1 ? "poimen" : "acme";
        }, false);
        await journey.ask("mode", async () => {
          if (pass === 1) requestBack();
          return "workspace";
        }, false);
        expect(namespace).toBe("acme");
        break;
      } catch (error) {
        expect(error).toBeInstanceOf(JourneyRestartError);
      }
    }

    expect(restored).toBe("poimen");
  });

  it("clears invalid downstream defaults when an upstream value changes", async () => {
    const journey = new NavigationJourney(async () => false);
    let pass = 0;
    let downstreamDefault: string | undefined = "not-observed";

    while (true) {
      journey.beginPass();
      pass += 1;
      try {
        await journey.ask("mode", async () => pass === 1 ? "workspace" : "standalone", false);
        await journey.ask("role", async (previous) => {
          if (pass === 1) return "root";
          if (pass === 2) requestBack();
          downstreamDefault = previous;
          return "root";
        }, false);
        await journey.ask("repo", async () => {
          if (pass === 1) requestBack();
          return "app";
        }, false);
        break;
      } catch (error) {
        expect(error).toBeInstanceOf(JourneyRestartError);
      }
    }

    expect(downstreamDefault).toBeUndefined();
  });

  it("uses first-step Escape as a safe whole-journey cancellation confirmation", async () => {
    const journey = new NavigationJourney(async () => true);
    journey.beginPass();
    await expect(journey.ask("first", async () => requestBack(), false))
      .rejects.toBeInstanceOf(JourneyCancelledError);
  });

  it("keeps Ctrl+C distinct from Back", async () => {
    const exit = Object.assign(new Error("SIGINT"), { name: "ExitPromptError" });
    await expect(promptWithNavigation(async () => { throw exit; }, {
      allowBack: true,
      interactiveKeypress: false,
    })).resolves.toEqual({ type: "cancel" });
  });
});
