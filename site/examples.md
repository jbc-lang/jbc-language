# jBC by example

## First jBC programs

Learn jBC by running short programs and changing the inputs. Use the Run
button to open a program in the playground. You can also save a program
as <code>example.b</code> and run <code>uvx jbcc --run example.b</code>
with uv and a C compiler installed.

### Print a greeting

[CRT](#CRT) prints to the terminal and adds a newline. Text in single quotes
is a string literal.

    CRT 'Hello from jBC!'

Expected output is <samp>Hello from jBC!</samp>. Change the greeting and run it again.

### Calculate a total

Variables need no type declaration. Assign a value with <code>=</code> before
reading it. Arithmetic can use a numeric string such as <code>'3'</code>.
The <code>:</code> operator joins text and values for display.

    quantity = '3'
    unit_price = 12
    total = quantity * unit_price
    CRT 'Total: ' : total

Expected output is <samp>Total: 36</samp>. See [Numeric variables](#Numeric_variables)
and [String variables](#String_variables).

### Make a decision

[IF](#IF_statement) chooses a branch based on a condition. Here <code>GE</code>
means greater than or equal to. Try changing the score to 59.

    score = 72
    IF score GE 60 THEN
      CRT 'Pass'
    END ELSE
      CRT 'Try again'
    END

Expected output is <samp>Pass</samp>.

### Choose between several cases

[BEGIN CASE](#CASE) checks each CASE in order and runs the first one that
matches. <code>CASE 1</code> is always true, so place it last as the fallback.

    status_code = 'S'
    BEGIN CASE
      CASE status_code EQ 'P'
        CRT 'Pending'
      CASE status_code EQ 'S'
        CRT 'Shipped'
      CASE 1
        CRT 'Unknown status'
    END CASE

Expected output is <samp>Shipped</samp>.

## Loops and strings

Repeat work with counted and conditional loops, then extract pieces of text.

### Add up a range

[FOR](#FOR) advances the counter by one each time and includes the upper
bound. Initialise the running total to zero before the first iteration.

    total = 0
    FOR i = 1 TO 5
      total += i
    NEXT
    CRT total

Expected output is <samp>15</samp>.

### Repeat while a condition holds

[LOOP](#LOOP) can stop when a condition is met. With WHILE at the top,
jBC checks the condition before running the body. This example counts
how many doublings take 3 past 20.

    amount = 3
    steps = 0
    LOOP WHILE amount LE 20 DO
      amount *= 2
      steps += 1
    REPEAT
    CRT 'Steps: ' : steps : ', amount: ' : amount

Expected output is <samp>Steps: 3, amount: 24</samp>.

### Extract part of a string

Use <code>text[start, length]</code> to take a
[substring](#String_variables). Positions start at 1, so the digits
in this code start at position 4.

    order_code = 'ORD4821'
    order_number = order_code[4, 4]
    CRT order_number

Expected output is <samp>4821</samp>.

### Split and count delimited text

[FIELD](#FIELD) extracts one part by position. [DCOUNT](#DCOUNT) counts the
parts, so a single item without any delimiter counts as one.

    colours = 'red|green|blue'
    second_colour = FIELD(colours, '|', 2)
    colour_count = DCOUNT(colours, '|')
    CRT second_colour : ' of ' : colour_count

Expected output is <samp>green of 3</samp>.

## MultiValue records and arrays

Build a record with multiple values in its fields, search those values,
and work with dimensioned arrays and select lists.

### Build a record with named fields

A [dynamic array](#Dynamic_arrays) is a string whose fields are separated
by field marks (<code>@FM</code>). Angle brackets address fields starting
at 1. [EQUATE](#EQUATE) gives the field positions meaningful names.

    EQUATE name_field TO 1
    EQUATE city_field TO 2
    contact = 'Mira Patel' : @FM : 'Leeds'
    contact<city_field> = 'York'
    CRT contact<name_field> : ' lives in ' : contact<city_field>

Expected output is <samp>Mira Patel lives in York</samp>.

### Store several values in one field

A field can contain values separated by <code>@VM</code>. A value can
contain subvalues separated by <code>@SM</code>. The coordinates in
<code>contact&lt;2, 2, 1&gt;</code> select field 2, value 2, subvalue 1.

    contact = 'Mira Patel'
    contact<2, 1> = 'home' : @SM : '0113 555 0101'
    contact<2, 2> = 'work' : @SM : '01904 555 0102'
    CRT contact<2, 2, 1> : ': ' : contact<2, 2, 2>

Expected output is <samp>work: 01904 555 0102</samp>.
See [Field, value and subvalue marks](#@AM_@FM_@VM_@SM_@TM).

### Find or add a value

[LOCATE](#LOCATE) returns the position when it finds a match. In prime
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

### Use a fixed-size array

[Dimensioned arrays](#Dimensioned_arrays) use parentheses. DIM declares
the size and [MAT](#MAT) fills every element with an initial value.
This example records two sales in one of three counters.

    DIM sales(3)
    MAT sales = 0
    sales(2) = 4
    sales(2) += 3
    CRT sales(2)

Expected output is <samp>7</samp>.

### Walk a select list

[SELECT](#SELECT) turns the fields of a dynamic array into a select list.
With an open file handle as its input, it selects the file's record keys.
[READNEXT](#READNEXT) returns true while it can fetch another key, which
makes it a convenient loop condition.

    keys = 'C001' : @FM : 'C002'
    SELECT keys TO pending_keys
    LOOP WHILE READNEXT key FROM pending_keys DO
      CRT 'Next key: ' : key
    REPEAT

Expected output is <samp>Next key: C001</samp> followed by
<samp>Next key: C002</samp> on the next line.

## Routines, conversions and files

Reuse a routine, check an identifier, convert dates, and read a keyed record.

### Call a local routine

[GOSUB](#GOSUB) jumps to a label in the same program. The routine shares
the program's variables. [RETURN](#RETURN) resumes execution after GOSUB.
[STOP](#STOP) ends the main program before it can fall through into the routine.

    first_name = 'Mira'
    last_name = 'Patel'
    GOSUB make_label
    CRT label_text
    STOP
    make_label:
      label_text = last_name : ', ' : first_name
      RETURN

Expected output is <samp>Patel, Mira</samp>.

### Call a routine in another file

[CALL](#CALL) invokes a named [SUBROUTINE](#SUBROUTINE). When you pass a
variable, the routine can assign a result back to it. Save this program as
<code>main.b</code>.

    quantity = 3
    unit_price = 12
    total = 0
    CALL calculate_total(quantity, unit_price, total)
    CRT total

Save the routine as <code>calculate_total.b</code>.

    SUBROUTINE calculate_total(quantity, unit_price, total)
      total = quantity * unit_price
      RETURN
    END

Run <code>uvx jbcc --run main.b calculate_total.b</code> from the directory
with both files. Expected output is <samp>36</samp>.

### Check the shape of an identifier

[MATCHES](#MATCHES) checks the whole string against a jBC pattern.
<code>2A4N</code> means two letters followed by four digits. Try adding
an extra digit to see the other branch.

    item_id = 'AB1234'
    IF item_id MATCHES '2A4N' THEN
      CRT 'Valid identifier'
    END ELSE
      CRT 'Invalid identifier'
    END

Expected output is <samp>Valid identifier</samp>.

### Work with dates

[ICONV](#ICONV) turns a written date into an internal day number. Add one
to move to the next day, then use [OCONV](#OCONV) to display it. This
example advances to leap day.

    day = ICONV('20240228', 'D')
    next_day = day + 1
    CRT OCONV(next_day, 'D')

Expected output is <samp>29 FEB 2024</samp> with English month names.

### Write and read a record by key

[OPEN](#OPEN) gives you a file handle. [WRITE](#WRITE) stores a dynamic array
under a record key and [READ](#READ) retrieves it. [ABORT](#ABORT) reports
error 201 if the file cannot be opened. The READ statement's ELSE branch
handles a failed read.

    OPEN 'EXAMPLE.CONTACTS' TO contacts ELSE ABORT 201, 'EXAMPLE.CONTACTS'
    contact = 'Mira Patel' : @FM : 'York'
    WRITE contact ON contacts, 'C001' ON ERROR
      CRT 'Could not write C001'
      STOP
    END
    READ saved_contact FROM contacts, 'C001' THEN
      CRT saved_contact<1> : ' lives in ' : saved_contact<2>
    END ELSE
      CRT 'Could not read C001'
    END

Save the program as <code>contacts.b</code> and run
<code>uvx jbcc --memory-file EXAMPLE.CONTACTS --run contacts.b</code>.
jbcc starts with an empty in-memory file for this run. Expected output
is <samp>Mira Patel lives in York</samp>.

## Complete programs

These programs put loops, strings, arrays and routines to work.
Use Run to open one in the playground, or download its source and run it
with jbcc using a command such as <code>uvx jbcc --run fizzbuzz.b</code>.
The sources come from the [jbcc program fixtures](https://github.com/jbc-lang/jbcc/tree/5b2e81d47eaa5f3b85e919883c61d5d247885c4d/tests/programs)
and are distributed under the [MIT License](/examples/LICENSE.txt).

### FizzBuzz

[MOD](#MOD) tests divisibility while the loop counts from 1 to 100.
The <code>:=</code> operator appends each matching word, so 15 prints
<samp>FizzBuzz</samp> and 16 prints <samp>16</samp>.
[Download fizzbuzz.b](/examples/fizzbuzz.b).

{{program:fizzbuzz.b}}

### Factorial

Start with a product of 1 and use [FOR](#FOR) to multiply it by each
integer from 2 through 20. The program prints <samp>2432902008176640000</samp>.
Try setting <code>number</code> to 5 to get <samp>120</samp>.
[Download factorial.b](/examples/factorial.b).

{{program:factorial.b}}

### Quine

A quine prints its own source. This one stores its printing expression
in <code>Q</code> and uses [CHAR](#CHAR) to print the punctuation around
that string. The output is the complete line below, including the final
newline. [Download quine.b](/examples/quine.b).

{{program:quine.b}}

### Maze

The program carves a passage to an unvisited neighbour and backtracks
when it reaches a dead end. A [dynamic array](#Dynamic_arrays) holds the
path, and [GOSUB](#GOSUB) calls routines to choose a neighbour and open a
wall. The default maze is 12 by 8 cells. To set the width, height and
seed, [download maze.b](/examples/maze.b) and run
<code>uvx jbcc --run maze.b -- 30 15 7</code>. The same seed and dimensions
give the same maze.

{{program:maze.b}}

### Sieve of Eratosthenes

A [dimensioned array](#Dimensioned_arrays) records which numbers are
composite. For each prime, an inner loop marks its multiples from its
square onward. [FMT](#FMT) aligns the primes in columns, and the last
line reports <samp>46 primes up to 200</samp>.
[Download sieve.b](/examples/sieve.b).

{{program:sieve.b}}

### Rule 110

This cellular automaton starts with one live cell in a row of 63. Each
cell's next state depends on its current state and its two neighbours.
The three states form a number from 0 to 7, which selects a character
from the rule string. A second array holds the new states until [MAT](#MAT)
copies them back together. The output shows 32 generations, with
<samp>#</samp> for live cells and <samp>.</samp> for dead cells.
[Download rule110.b](/examples/rule110.b).

{{program:rule110.b}}
