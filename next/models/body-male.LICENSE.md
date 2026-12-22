# body-male.glb: credits and licence

The 3D body on Body › Overview. This file is licensed under
[Creative Commons Attribution-ShareAlike 4.0 International](https://creativecommons.org/licenses/by-sa/4.0/) (CC BY-SA 4.0).
The rest of the app is not covered by that licence. Anyone who passes this file on, changed or not, keeps this notice and the same licence.

- **Z-Anatomy, the libre 3D atlas of anatomy**, CC BY-SA 4.0, https://github.com/Z-Anatomy/Models-of-human-anatomy,
  based on **BodyParts3D, © The Database Center for Life Science**, CC BY 4.0, https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
- Taken from the npm package `@authorod/svitylo-3d-anatomy-data` 1.2.0 (Svitylo 3D Anatomy Atlas; it converted, simplified and packed the Z-Anatomy models).

Changes made for Otto (`tools/build-body-model.mjs`): muscles sorted into the 13 muscle groups of `exercises.primary_muscle`;
skin, fasciae, organs, vessels and nerves left out; everything hidden from outside removed; the lower part of the latissimus dorsi
(a flat tendon sheet over the spinal erectors) counted as lower back and the patellar ligament as tendon; simplified again and
written as one mesh and one material per group.

A reference body of one adult man, not a scan of Samuel, and not for diagnosis.
