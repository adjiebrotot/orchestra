# Flag artwork

This folder holds the SVG files of the flags whose emblems the app does not draw itself
(`packages/render/src/country-flags.ts`, design 4.5). The app loads a file only when a banner, a flag, or a
prop shows its flag, so the first download holds none of them (design 7.2). The code crops the
emblem from the file and draws it on its own field. Thus the emblem keeps its form at any
aspect and can stay upright on a vertical banner.

Each file is the current revision of Wikimedia Commons on 18 November 2026. Each file page gives
the license "Public domain". The SHA-1 of each
file is the same as the SHA-1 that the Commons API gives for that revision.

| File | Flag | Source | Revision | Bytes | SHA-256 |
|---|---|---|---|---|---|
| `ar.svg` | Argentina | <https://commons.wikimedia.org/wiki/File:Flag_of_Argentina.svg> | 2012-09-12 | 4,994 | `dafb5bc6543c59249be9c7dec2298eaeaa1fe7805a62754990315cc6db93b2f3` |
| `bn.svg` | Brunei | <https://commons.wikimedia.org/wiki/File:Flag_of_Brunei.svg> | 2026-03-31 | 31,244 | `11c704ce4271bcbddd1c372cb6dd457a278c51ce7db7ad98ab5f5c5517695dd6` |
| `br.svg` | Brazil | <https://commons.wikimedia.org/wiki/File:Flag_of_Brazil.svg> | 2024-08-09 | 4,243 | `041479c6a955990d32c8e45b7283afcd62eacc3592eba9bbf0162299ad77ff01` |
| `ca.svg` | Canada | <https://commons.wikimedia.org/wiki/File:Flag_of_Canada.svg> | 2019-03-18 | 699 | `95b9eb0eaa176454215088c005a07df3df7564093b9f1d6475bb1fd61a16bb10` |
| `es.svg` | Spain | <https://commons.wikimedia.org/wiki/File:Flag_of_Spain.svg> | 2024-01-15 | 155,900 | `af0b860424a9bd6af63dce070d7f7cb4c7b490c6269fc1cd4f35c45679a20500` |
| `ir.svg` | Iran | <https://commons.wikimedia.org/wiki/File:Flag_of_Iran.svg> | 2025-06-25 | 2,218 | `c1d6eb64f7060fb362ad8efd0205cdd37c7443fa1f009b9882feede56022009c` |
| `kh.svg` | Cambodia | <https://commons.wikimedia.org/wiki/File:Flag_of_Cambodia.svg> | 2026-04-19 | 10,374 | `d3e7df02fdb48d08e6784f4c3eead2c026fe458a8cdea8d09c78cded471eac35` |
| `kz.svg` | Kazakhstan | <https://commons.wikimedia.org/wiki/File:Flag_of_Kazakhstan.svg> | 2023-04-24 | 9,668 | `bcf331e5a92785976aabe77aeac25de912e97d4e20557c521359e1033d1450af` |
| `mn.svg` | Mongolia | <https://commons.wikimedia.org/wiki/File:Flag_of_Mongolia.svg> | 2022-10-24 | 1,526 | `b7ccaa99a79fe613cb0a8953ef2f49b25f5e56c5c2b05b5725627ff01d60af6f` |
| `mx.svg` | Mexico | <https://commons.wikimedia.org/wiki/File:Flag_of_Mexico.svg> | 2026-05-03 | 117,180 | `bcfebaa9d94827919e65c5414e4ee35a076f89520a1b57d75e0949e1ca81c3b9` |
| `ph.svg` | Philippines | <https://commons.wikimedia.org/wiki/File:Flag_of_the_Philippines.svg> | 2024-08-17 | 892 | `b0010e0b5f5945506e98b76f3469faf964c1ce30de75673186d303f9112b5454` |
| `pt.svg` | Portugal | <https://commons.wikimedia.org/wiki/File:Flag_of_Portugal.svg> | 2024-06-01 | 13,091 | `20ddeda8a3c2960f6d8d7cf88cec827aad537143431a0828e789f55d0cd923ce` |
| `sa.svg` | Saudi Arabia | <https://commons.wikimedia.org/wiki/File:Flag_of_Saudi_Arabia.svg> | 2023-03-23 | 28,593 | `b0b36326e3e5b74624ee8b5de8273ea00f7bbe9b5ba0da6250cbe7b3c637505e` |
| `va.svg` | Vatican City | <https://commons.wikimedia.org/wiki/File:Flag_of_Vatican_City_(2023%E2%80%93present).svg> | 2024-10-17 | 142,914 | `59ac80ec65dde9fbbf6456609baa583218bf4290bd2a50b2616c354b1660724e` |

The flag of ASEAN is not on Wikimedia Commons with a free license, so the code draws it from a
reference image.

## flag-icons

These files show the emblems of more flags: the arms, the seals, the animals, the texts, and the
ornaments that the code does not draw. Each file is the file of the same flag in
[flag-icons](https://github.com/lipis/flag-icons) 7.5.0 (`npm pack flag-icons@7.5.0`), MIT
license (`LICENSE-flag-icons.txt`), with two changes: the paths of the field (the stripes, the
bands, and the plain background) are removed, so that the emblem stands on a transparent
background, and the root element has `width="640" height="480"`, so that the browser gives the
image a size. Zimbabwe also loses its triangle and its star, which the code draws. The code draws
each field and puts the emblem on it, upright on a vertical banner.

| File | Flag | Source in the package | Bytes | SHA-256 |
|---|---|---|---|---|
| `af.svg` | Afghanistan (2004–2021) | `flags/4x3/af.svg` | 19,076 | `0a1afc0846a32fda10927db639edfb4144ef23010563f9c5b56f0b21741daff1` |
| `ao.svg` | Angola | `flags/4x3/ao.svg` | 1,541 | `1cc0b4c42919767aeacb521aea522e89c6bfd9b4eaffbdc991991b0a9cb3f109` |
| `bo.svg` | Bolivia | `flags/4x3/bo.svg` | 102,779 | `24ee74080d3b4cc7bce9ff5124bbc82c4ebc7ecf0fedf297f60c55d31d917125` |
| `by.svg` | Belarus | `flags/4x3/by.svg` | 2,013 | `8ff06f738e52376e3f383490aa201b5faf3d66560e9083c9034ee0d284746d70` |
| `do.svg` | Dominican Republic | `flags/4x3/do.svg` | 40,206 | `204b304822d51fd3d4c26254d1924a9b27f1b0cac7fcef52bbd836c619f53003` |
| `ec.svg` | Ecuador | `flags/4x3/ec.svg` | 28,672 | `2ad497a451c776bd976d067eeca965158aaca142ad9d640b31a2a2cb532208b1` |
| `eg.svg` | Egypt | `flags/4x3/eg.svg` | 8,624 | `95ff1ab93364eff060a30e12433a487a5c6c4e013f4b90180db678cdc20b598c` |
| `et.svg` | Ethiopia | `flags/4x3/et.svg` | 1,018 | `2e1ee94e369ab97eb68725e41509f4fd6dbe7d5ecaede866f41a3b558cf2ca96` |
| `gbwls.svg` | Wales | `flags/4x3/gb-wls.svg` | 9,038 | `62f14e74ec20a6eee23289410249fa8084d91c80909bdaf0188e2cc08f8dbb68` |
| `gt.svg` | Guatemala | `flags/4x3/gt.svg` | 31,286 | `105e194b214e094293182bf7f73bbf7bd10402ebd20bd842c08c64c8f32d70e2` |
| `hr.svg` | Croatia | `flags/4x3/hr.svg` | 30,661 | `7edeae1ff3015026ab7b98f63af4fde803f638de1f6d157c88d8112099fb8b47` |
| `ht.svg` | Haiti | `flags/4x3/ht.svg` | 13,242 | `6460370e97f9eec43072b2c102323d3503fe8a75229b4520db6d4f7e2139f88c` |
| `iq.svg` | Iraq | `flags/4x3/iq.svg` | 1,318 | `f5454c275ecd984df6746b31c705e011bc41d7e5cf5f37ebaa61dc2033837766` |
| `ke.svg` | Kenya | `flags/4x3/ke.svg` | 1,304 | `e5a3ccc07b773470c4f1721ec8372cceacae37b3b7fc51583f6846abfb2087ca` |
| `lb.svg` | Lebanon | `flags/4x3/lb.svg` | 2,678 | `02439d95cdafbea2b09e30cdeba7f302a0c5842c227fe6ab20863c389e9bd829` |
| `lk.svg` | Sri Lanka | `flags/4x3/lk.svg` | 10,542 | `b9f70269daa5b3725d438d8d0891d04a4d58be518b2fedc170ccf35b748fdae9` |
| `mw.svg` | Malawi | `flags/4x3/mw.svg` | 3,460 | `3fb0ab310a97dbd0638e734c834a6220801d98e5fef626070ac67c5233f636da` |
| `mz.svg` | Mozambique | `flags/4x3/mz.svg` | 2,218 | `0afa1e6e8bacf62a22e6bc8de94c0aab62677dadef8be4a5505bd407b3f3abda` |
| `np.svg` | Nepal | `flags/4x3/np.svg` | 1,030 | `3b3a31502940e93f0e2070c113168a7004600f24bba5ea3b16ded218a4e0a07d` |
| `om.svg` | Oman | `flags/4x3/om.svg` | 22,030 | `ad8e5f5ace1d9086a9623928c3232452d1c2e9fc662f9fa3a62e71e6c1d5dcbd` |
| `py.svg` | Paraguay | `flags/4x3/py.svg` | 16,080 | `7cda96bbcd8d388943bd29ed0806f22a74da9297f90a1e480edce0624d584ef5` |
| `rs.svg` | Serbia | `flags/4x3/rs.svg` | 181,533 | `145d2eb2e5e20263b0326fc75ce06acb81a1657508b3a7468ba7e9b0721a01cc` |
| `ug.svg` | Uganda | `flags/4x3/ug.svg` | 3,525 | `d20663010d0f3015dd2ffbb7a3c40c187f762767f3a0df4469814a4313de16f3` |
| `uy.svg` | Uruguay | `flags/4x3/uy.svg` | 1,599 | `5f4e9690113cde1b8176999d1b539cc77c1e271aa9253693083eedf5c4b22728` |
| `zm.svg` | Zambia | `flags/4x3/zm.svg` | 5,246 | `385139a276c48157217ae32f1e63b7bd6874de2982a936d676bb70d52c4a19fa` |
| `zw.svg` | Zimbabwe | `flags/4x3/zw.svg` | 5,861 | `514fcdade123e6d7b28ff5a813cf05607b37329ccb0fd1027613914cc5ece25d` |
