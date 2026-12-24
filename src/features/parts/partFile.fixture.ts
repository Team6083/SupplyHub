/** A part file as people write them: comments, fields this app does not edit, non-ASCII text, a variant. For tests. */
export const PART_FILE = `# A variant of the plain bracket.
key: bracket-m3
adopt:
  id: 0123456789abcdef01234567
  version: 3
name: L 型支架 – M3 # shown in lists
description: 鋁合金／陽極處理，兩孔。
category: brackets
variantOf: bracket
# measured on the sample
parameters:
  - template: length
    value: 10.0 # nominal
    unit: mm
  - template: size-code
    value: "0805"
  - template: coated
    value: no
manufacturerParts:
  - key: bracket-m3-acme
    company: acme
    mpn: 0805
    url: https://acme.example.com/bracket?size=m3#drawing
supplierParts:
  - key: bracket-m3-shop
    company: acme
    manufacturerPart: bracket-m3-acme
    sku:   311-10K   # odd spacing stays
    packQuantity: 100
`;
