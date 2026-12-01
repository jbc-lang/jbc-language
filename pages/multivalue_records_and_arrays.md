# MultiValue records and arrays

Build a record with multiple values in its fields, search those values,
and work with dimensioned arrays and select lists.

## Build a record with named fields

A [dynamic array](https://jbc-lang.org/pages/dynamic_arrays.md) is a string whose fields are separated
by field marks (<code>@FM</code>). Angle brackets address fields starting
at 1. [EQUATE](https://jbc-lang.org/pages/equate.md) gives the field positions meaningful names.

    EQUATE name_field TO 1
    EQUATE city_field TO 2
    contact = 'Mira Patel' : @FM : 'Leeds'
    contact<city_field> = 'York'
    CRT contact<name_field> : ' lives in ' : contact<city_field>

Expected output is <samp>Mira Patel lives in York</samp>.

## Store several values in one field

A field can contain values separated by <code>@VM</code>. A value can
contain subvalues separated by <code>@SM</code>. The coordinates in
<code>contact&lt;2, 2, 1&gt;</code> select field 2, value 2, subvalue 1.

    contact = 'Mira Patel'
    contact<2, 1> = 'home' : @SM : '0113 555 0101'
    contact<2, 2> = 'work' : @SM : '01904 555 0102'
    CRT contact<2, 2, 1> : ': ' : contact<2, 2, 2>

Expected output is <samp>work: 01904 555 0102</samp>.
See [Field, value and subvalue marks](https://jbc-lang.org/pages/@am_@fm_@vm_@sm_@tm.md).

## Find or add a value

[LOCATE](https://jbc-lang.org/pages/locate.md) returns the position when it finds a match. In prime
emulation, used by T24 and jbcc by default, <code>product&lt;2, 1&gt;</code>
starts the search at value 1 of field 2. An index of -1 in an assignment
appends at that level. Change the tag to <code>blue</code> to try the
found branch.

    product = 'Notebook' : @FM : 'blue' : @VM : 'ruled'
    tag = 'linen'
    LOCATE tag IN product<2, 1> SETTING position THEN
      CRT 'Already at position ' : position
    END ELSE
      product<2, -1> = tag
      CRT 'Added ' : product<2, 3>
    END

Expected output is <samp>Added linen</samp>.

## Use a fixed-size array

[Dimensioned arrays](https://jbc-lang.org/pages/dimensioned_arrays.md) use parentheses. DIM declares
the size and [MAT](https://jbc-lang.org/pages/mat.md) fills every element with an initial value.
This example records two sales in one of three counters.

    DIM sales(3)
    MAT sales = 0
    sales(2) = 4
    sales(2) += 3
    CRT sales(2)

Expected output is <samp>7</samp>.

## Walk a select list

[SELECT](https://jbc-lang.org/pages/select.md) turns the fields of a dynamic array into a select list.
With an open file handle as its input, it selects the file's record keys.
[READNEXT](https://jbc-lang.org/pages/readnext.md) returns true while it can fetch another key, which
makes it a convenient loop condition.

    keys = 'C001' : @FM : 'C002'
    SELECT keys TO pending_keys
    LOOP WHILE READNEXT key FROM pending_keys DO
      CRT 'Next key: ' : key
    REPEAT

Expected output is <samp>Next key: C001</samp> followed by
<samp>Next key: C002</samp> on the next line.
