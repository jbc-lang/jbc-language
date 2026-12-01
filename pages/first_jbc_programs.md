# First jBC programs

Learn jBC by running short programs and changing the inputs. Use the Run
button to open a program in the playground. You can also save a program
as <code>example.b</code> and run <code>uvx jbcc --run example.b</code>
with uv and a C compiler installed.

## Print a greeting

[CRT](https://jbc-lang.org/pages/crt.md) prints to the terminal and adds a newline. Text in single quotes
is a string literal.

    CRT 'Hello from jBC!'

Expected output is <samp>Hello from jBC!</samp>. Change the greeting and run it again.

## Calculate a total

Variables need no type declaration. Assign a value with <code>=</code> before
reading it. Arithmetic can use a numeric string such as <code>'3'</code>.
The <code>:</code> operator joins text and values for display.

    quantity = '3'
    unit_price = 12
    total = quantity * unit_price
    CRT 'Total: ' : total

Expected output is <samp>Total: 36</samp>. See [Numeric variables](https://jbc-lang.org/pages/numeric_variables.md)
and [String variables](https://jbc-lang.org/pages/string_variables.md).

## Make a decision

[IF](https://jbc-lang.org/pages/if_statement.md) chooses a branch based on a condition. Here <code>GE</code>
means greater than or equal to. Try changing the score to 59.

    score = 72
    IF score GE 60 THEN
      CRT 'Pass'
    END ELSE
      CRT 'Try again'
    END

Expected output is <samp>Pass</samp>.

## Choose between several cases

[BEGIN CASE](https://jbc-lang.org/pages/case.md) checks each CASE in order and runs the first one that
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
