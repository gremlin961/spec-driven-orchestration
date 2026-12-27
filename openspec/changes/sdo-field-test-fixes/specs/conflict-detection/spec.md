## MODIFIED Requirements

### Requirement: Shared-surface glob overlap detection
`detectPortfolioConflicts` SHALL flag concurrent active changes whose declared `shared_surfaces` globs can match a common file path, while suppressing noise between changes that cannot implement concurrently due to a transitive `hard`-first dependency order.

#### Scenario: Overlapping directory wildcards and concrete paths are detected
- **WHEN** change `A` declares `shared_surfaces: [".github/workflows/*"]` and change `B` declares `shared_surfaces: [".github/workflows/ci.yml"]` (or both declare `"pnpm-lock.yaml"`) and neither transitively depends on the other via a `hard`-first dependency path
- **THEN** `detectPortfolioConflicts` emits a `shared-surface-overlap` finding with `severity: "warning"` identifying both changes and their overlapping patterns

#### Scenario: Disjoint shared surfaces produce no overlap finding
- **WHEN** change `A` declares `shared_surfaces: ["packages/forge/**"]` and change `B` declares `shared_surfaces: ["packages/conflicts/**"]`
- **THEN** `globsPotentiallyOverlap` returns `false` and no `shared-surface-overlap` finding is emitted

#### Scenario: Transitively hard-ordered changes do not emit shared-surface-overlap warnings
- **WHEN** change `C` depends on `B` (`mode: hard`) and `B` depends on `A` (`mode: contract` or `mode: hard`), and both `C` and `A` (or `C` and `B`) declare the same `shared_surfaces` entry
- **THEN** `detectPortfolioConflicts` suppresses `shared-surface-overlap` for `(C, B)` and `(C, A)` because `C` cannot start until both `B` and `A` are archived
- **AND** `detectPortfolioConflicts` still emits `shared-surface-overlap` for `(B, A)` when `B` depends on `A` in `contract` mode (since `B` and `A` can implement concurrently)
