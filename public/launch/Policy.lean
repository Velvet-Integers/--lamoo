-- Lamoo devnet v1. Integer policy model, independent of network and UI.
-- days counts the guaranteed no-withdrawal period after graduation.
-- A value of 100 for permanent means all LP principal stays locked.
structure Terms where
  supply : Nat
  dbcBps : Nat
  poolBps : Nat
  permanent : Nat
  days : Nat

def plans : List Terms := [
  ⟨1000000000, 100, 100, 100, 0⟩,
  ⟨100000000, 50, 50, 75, 30⟩,
  ⟨10000000, 150, 150, 50, 0⟩ ]

def risk (p : Terms) (cap fee lock days : Nat) : Nat :=
  (if p.supply > cap then 1 else 0) +
  (if p.dbcBps > fee ∨ p.poolBps > fee then 2 else 0) +
  (if p.permanent < lock then 4 else 0) +
  (if p.permanent < 100 ∧ p.days < days then 8 else 0)

theorem noFalsePass (p : Terms) (s f l d : Nat) :
    risk p s f l d = 0 ↔
    p.supply ≤ s ∧ p.dbcBps ≤ f ∧ p.poolBps ≤ f ∧
    l ≤ p.permanent ∧ (100 ≤ p.permanent ∨ d ≤ p.days) := by
  unfold risk
  repeat' first | split | omega

def eligible (p : Terms) (age : Nat) :=
  if p.days ≤ age then 100 - p.permanent else 0

theorem noEarlyExit (p : Terms) (s f l d age : Nat)
    (ok : risk p s f l d = 0) (early : age < d) : eligible p age = 0 := by
  have h := (noFalsePass p s f l d).mp ok
  unfold eligible
  split <;> omega

theorem permanentFloor (p : Terms) (s f l d age : Nat)
    (ok : risk p s f l d = 0) : eligible p age ≤ 100 - l := by
  have h := (noFalsePass p s f l d).mp ok
  unfold eligible
  split <;> omega

theorem graduationFee (p : Terms) (s f l d : Nat) (migrated : Bool)
    (ok : risk p s f l d = 0) :
    (if migrated then p.poolBps else p.dbcBps) ≤ f := by
  have h := (noFalsePass p s f l d).mp ok
  split <;> omega

def table : List Nat :=
  plans.flatMap fun p =>
  [10000000, 100000000, 1000000000].flatMap fun s =>
  [50, 100, 150].flatMap fun f =>
  [50, 75, 100].flatMap fun l =>
  [0, 30, 90, 365].map fun d => risk p s f l d
set_option maxRecDepth 4096 in
example : table.length = 324 := by decide
#print axioms noFalsePass
#print axioms noEarlyExit
#print axioms permanentFloor
#print axioms graduationFee
#eval table
