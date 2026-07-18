import { DiscoveryResult, FrameworkContext } from "../types/index.js";

export interface ProfileRecommendation {
  profileId: string;
  matchedHints: string[];
}

/**
 * Technology-profile recommendation from catalog detection hints.
 * Hints are RECOMMENDATIONS only — a human must confirm activation
 * (.poimen/profiles/catalog.yaml).
 */
export function recommendProfiles(ctx: FrameworkContext, d: DiscoveryResult): ProfileRecommendation[] {
  const recs: ProfileRecommendation[] = [];
  for (const profileId of Object.keys(ctx.profileCatalog)) {
    if (profileId === "aws-typescript-cdk") {
      const matched: string[] = [];
      if (d.hasCdkJson) matched.push("cdk.json present at the repository root");
      if (d.hasAwsCdkDependency) matched.push("aws-cdk-lib (or @aws-cdk/*) in package.json dependencies");
      if (d.hasTsconfig) matched.push("tsconfig.json present");
      // Require real CDK evidence, not TypeScript alone.
      if ((d.hasCdkJson || d.hasAwsCdkDependency) && d.hasTsconfig) {
        recs.push({ profileId, matchedHints: matched });
      }
    }
  }
  return recs;
}
