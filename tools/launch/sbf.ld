/* SIMD-0189 strict two-segment layout (sBPF v3). */
PHDRS {
  rodata PT_LOAD FLAGS(4);
  code PT_LOAD FLAGS(1);
}
SECTIONS {
  .rodata 0 : { *(.rodata*) . = ALIGN(8); } :rodata
  .text 0x100000000 : { *(.text*) } :code
  /DISCARD/ : { *(.eh_frame*) *(.comment*) }
}
