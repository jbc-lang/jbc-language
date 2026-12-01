# Loops and strings

Repeat work with counted and conditional loops, then extract pieces of text.

## Add up a range

[FOR](https://jbc-lang.org/pages/for.md) advances the counter by one each time and includes the upper
bound. Initialise the running total to zero before the first iteration.

    total = 0
    FOR i = 1 TO 5
      total += i
    NEXT
    CRT total

Expected output is <samp>15</samp>.

## Repeat while a condition holds

[LOOP](https://jbc-lang.org/pages/loop.md) can stop when a condition is met. With WHILE at the top,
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

## Extract part of a string

Use <code>text[start, length]</code> to take a
[substring](https://jbc-lang.org/pages/string_variables.md). Positions start at 1, so the digits
in this code start at position 4.

    order_code = 'ORD4821'
    order_number = order_code[4, 4]
    CRT order_number

Expected output is <samp>4821</samp>.

## Split and count delimited text

[FIELD](https://jbc-lang.org/pages/field.md) extracts one part by position. [DCOUNT](https://jbc-lang.org/pages/dcount.md) counts the
parts, so a single item without any delimiter counts as one.

    colours = 'red|green|blue'
    second_colour = FIELD(colours, '|', 2)
    colour_count = DCOUNT(colours, '|')
    CRT second_colour : ' of ' : colour_count

Expected output is <samp>green of 3</samp>.
