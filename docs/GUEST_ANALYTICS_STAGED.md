# Guest analytics: inactive browser candidates

Source: frozen PR #334, commit 2abdcdc0c3c13f51456592a6df5abf195a2d68ba. The browser transport and route binding remain intentionally unmounted. Importing or staging these files is not consent or permission to collect data. No automatic start, dummy imports, or active UI binding is added by this integration.

Before activation: approve the explicit consent UI and policy revision; verify guest/account transitions, opt-out and revocation, retention and privacy controls, eligibility and native/browser lifecycle, distributed abuse protection, and real-device acceptance. Do not enable TRAKSOS_ANALYTICS_ENABLED or configure production collection as part of this candidate. Administrative weekly preview is provisional, small groups are suppressed, and no external export or business-outcome inference is approved. Regional reporting and capture also require explicit deployment configuration; no such configuration is changed here.

Previous #334 exact-head CI: 783/783 server tests, four other workflows green, strict reachability failed on these two deliberately inactive files. This manifest records exact bytes and blockers under the existing inventory policy; the reachability audit and all tests remain enabled. New combined HEAD requires fresh CI and acceptance.
