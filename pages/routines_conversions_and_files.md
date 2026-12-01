# Routines, conversions and files

Reuse a routine, check an identifier, convert dates, and read a keyed record.

## Call a local routine

[GOSUB](https://jbc-lang.org/pages/gosub.md) jumps to a label in the same program. The routine shares
the program's variables. [RETURN](https://jbc-lang.org/pages/return.md) resumes execution after GOSUB.
[STOP](https://jbc-lang.org/pages/stop.md) ends the main program before it can fall through into the routine.

    first_name = 'Mira'
    last_name = 'Patel'
    GOSUB make_label
    CRT label_text
    STOP
    make_label:
      label_text = last_name : ', ' : first_name
      RETURN

Expected output is <samp>Patel, Mira</samp>.

## Call a routine in another file

[CALL](https://jbc-lang.org/pages/call.md) invokes a named [SUBROUTINE](https://jbc-lang.org/pages/subroutine.md). When you pass a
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

## Check the shape of an identifier

[MATCHES](https://jbc-lang.org/pages/matches.md) checks the whole string against a jBC pattern.
<code>2A4N</code> means two letters followed by four digits. Try adding
an extra digit to see the other branch.

    item_id = 'AB1234'
    IF item_id MATCHES '2A4N' THEN
      CRT 'Valid identifier'
    END ELSE
      CRT 'Invalid identifier'
    END

Expected output is <samp>Valid identifier</samp>.

## Work with dates

[ICONV](https://jbc-lang.org/pages/iconv.md) turns a written date into an internal day number. Add one
to move to the next day, then use [OCONV](https://jbc-lang.org/pages/oconv.md) to display it. This
example advances to leap day.

    day = ICONV('20240228', 'D')
    next_day = day + 1
    CRT OCONV(next_day, 'D')

Expected output is <samp>29 FEB 2024</samp> with English month names.

## Write and read a record by key

[OPEN](https://jbc-lang.org/pages/open.md) gives you a file handle. [WRITE](https://jbc-lang.org/pages/write.md) stores a dynamic array
under a record key and [READ](https://jbc-lang.org/pages/read.md) retrieves it. [ABORT](https://jbc-lang.org/pages/abort.md) reports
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
