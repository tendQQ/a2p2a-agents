# Third-party licenses

<!-- The provenance and LGPL sections are editorial supplements. Preserve them when refreshing the generated dependency inventory. -->

## LGPL-3.0-or-later components

| Bundled with `sharp` / 随 `sharp` 分发 | Declared package license / 包声明 |
| --- | --- |
| `@img/sharp-win32-x64@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` |
| `@img/sharp-wasm32@0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later AND MIT` |

These packages contain prebuilt libvips binaries (libvips 8.18.7, as recorded in each package's `versions.json`). Other libraries in the binaries have their own terms, as listed in the upstream README shipped with each package. / 两个包都包含 libvips 预编译二进制（各包 `versions.json` 记录 libvips 版本为 8.18.7）。二进制还含适用各自条款的其他库，见各包附带的上游 README。

The components are distributed as separate, unmodified files under `vendor/kernel/node_modules/@img/`. Users may replace them with compatible versions: use an ABI-compatible Windows build or a compatible WASM build with the matching loader. This notice does not limit rights granted by the LGPL. / 这些组件以独立文件形式随包分发，未做修改；使用者可自行替换为其他兼容版本：Windows 使用 ABI 兼容构建，WASM 使用与加载器配套的兼容构建。本声明不限制 LGPL 授予的权利。

### Source access / 源码获取

- Sharp source / Sharp 源码（对应 `0.35.5`）: https://github.com/lovell/sharp
- libvips source / libvips 源码（对应 `8.18.7`）: https://github.com/libvips/libvips
- Prebuilt binary release index / 预编译二进制发布页: https://github.com/lovell/sharp/releases
- Build recipes and dependency versions for the prebuilt binaries / 预编译二进制的构建配方与依赖版本: https://github.com/lovell/sharp-libvips — match the shipped packages' `versions.json` / 请按随包 `versions.json` 对照。

Before publication, verify that recipients can obtain the exact corresponding source and build materials for the binaries and their LGPL-covered dependencies under the chosen distribution method. For the WASM combined work, verify the materials or mechanism needed to relink or recombine with a modified library. These upstream links and the ability to replace a file do not, by themselves, demonstrate compliance. / 发布前须复核收件人能否通过选定的分发方式取得二进制及所含 LGPL 依赖的准确对应源码和构建材料；对 WASM 组合产物，还应复核能否替换库后重新链接或组合。上游链接和可替换的文件并不等于已经履行这些义务。

### GNU LGPL v3 — full text / 全文

Verbatim Free Software Foundation text from the locally installed Ubuntu `/usr/share/common-licenses/LGPL-3`. The two package-local `@img/*/LICENSE` files contain Apache-2.0, not the LGPL text. / GNU LGPL v3 原文取自本机 Ubuntu 的上述文件；两份 `@img/*/LICENSE` 提供的是 Apache-2.0，不包含 LGPL 正文。

~~~text
                   GNU LESSER GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <https://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.


  This version of the GNU Lesser General Public License incorporates
the terms and conditions of version 3 of the GNU General Public
License, supplemented by the additional permissions listed below.

  0. Additional Definitions.

  As used herein, "this License" refers to version 3 of the GNU Lesser
General Public License, and the "GNU GPL" refers to version 3 of the GNU
General Public License.

  "The Library" refers to a covered work governed by this License,
other than an Application or a Combined Work as defined below.

  An "Application" is any work that makes use of an interface provided
by the Library, but which is not otherwise based on the Library.
Defining a subclass of a class defined by the Library is deemed a mode
of using an interface provided by the Library.

  A "Combined Work" is a work produced by combining or linking an
Application with the Library.  The particular version of the Library
with which the Combined Work was made is also called the "Linked
Version".

  The "Minimal Corresponding Source" for a Combined Work means the
Corresponding Source for the Combined Work, excluding any source code
for portions of the Combined Work that, considered in isolation, are
based on the Application, and not on the Linked Version.

  The "Corresponding Application Code" for a Combined Work means the
object code and/or source code for the Application, including any data
and utility programs needed for reproducing the Combined Work from the
Application, but excluding the System Libraries of the Combined Work.

  1. Exception to Section 3 of the GNU GPL.

  You may convey a covered work under sections 3 and 4 of this License
without being bound by section 3 of the GNU GPL.

  2. Conveying Modified Versions.

  If you modify a copy of the Library, and, in your modifications, a
facility refers to a function or data to be supplied by an Application
that uses the facility (other than as an argument passed when the
facility is invoked), then you may convey a copy of the modified
version:

   a) under this License, provided that you make a good faith effort to
   ensure that, in the event an Application does not supply the
   function or data, the facility still operates, and performs
   whatever part of its purpose remains meaningful, or

   b) under the GNU GPL, with none of the additional permissions of
   this License applicable to that copy.

  3. Object Code Incorporating Material from Library Header Files.

  The object code form of an Application may incorporate material from
a header file that is part of the Library.  You may convey such object
code under terms of your choice, provided that, if the incorporated
material is not limited to numerical parameters, data structure
layouts and accessors, or small macros, inline functions and templates
(ten or fewer lines in length), you do both of the following:

   a) Give prominent notice with each copy of the object code that the
   Library is used in it and that the Library and its use are
   covered by this License.

   b) Accompany the object code with a copy of the GNU GPL and this license
   document.

  4. Combined Works.

  You may convey a Combined Work under terms of your choice that,
taken together, effectively do not restrict modification of the
portions of the Library contained in the Combined Work and reverse
engineering for debugging such modifications, if you also do each of
the following:

   a) Give prominent notice with each copy of the Combined Work that
   the Library is used in it and that the Library and its use are
   covered by this License.

   b) Accompany the Combined Work with a copy of the GNU GPL and this license
   document.

   c) For a Combined Work that displays copyright notices during
   execution, include the copyright notice for the Library among
   these notices, as well as a reference directing the user to the
   copies of the GNU GPL and this license document.

   d) Do one of the following:

       0) Convey the Minimal Corresponding Source under the terms of this
       License, and the Corresponding Application Code in a form
       suitable for, and under terms that permit, the user to
       recombine or relink the Application with a modified version of
       the Linked Version to produce a modified Combined Work, in the
       manner specified by section 6 of the GNU GPL for conveying
       Corresponding Source.

       1) Use a suitable shared library mechanism for linking with the
       Library.  A suitable mechanism is one that (a) uses at run time
       a copy of the Library already present on the user's computer
       system, and (b) will operate properly with a modified version
       of the Library that is interface-compatible with the Linked
       Version.

   e) Provide Installation Information, but only if you would otherwise
   be required to provide such information under section 6 of the
   GNU GPL, and only to the extent that such information is
   necessary to install and execute a modified version of the
   Combined Work produced by recombining or relinking the
   Application with a modified version of the Linked Version. (If
   you use option 4d0, the Installation Information must accompany
   the Minimal Corresponding Source and Corresponding Application
   Code. If you use option 4d1, you must provide the Installation
   Information in the manner specified by section 6 of the GNU GPL
   for conveying Corresponding Source.)

  5. Combined Libraries.

  You may place library facilities that are a work based on the
Library side by side in a single library together with other library
facilities that are not Applications and are not covered by this
License, and convey such a combined library under terms of your
choice, if you do both of the following:

   a) Accompany the combined library with a copy of the same work based
   on the Library, uncombined with any other library facilities,
   conveyed under the terms of this License.

   b) Give prominent notice with the combined library that part of it
   is a work based on the Library, and explaining where to find the
   accompanying uncombined form of the same work.

  6. Revised Versions of the GNU Lesser General Public License.

  The Free Software Foundation may publish revised and/or new versions
of the GNU Lesser General Public License from time to time. Such new
versions will be similar in spirit to the present version, but may
differ in detail to address new problems or concerns.

  Each version is given a distinguishing version number. If the
Library as you received it specifies that a certain numbered version
of the GNU Lesser General Public License "or any later version"
applies to it, you have the option of following the terms and
conditions either of that published version or of any later version
published by the Free Software Foundation. If the Library as you
received it does not specify a version number of the GNU Lesser
General Public License, you may choose any version of the GNU Lesser
General Public License ever published by the Free Software Foundation.

  If the Library as you received it specifies that a proxy can decide
whether future versions of the GNU Lesser General Public License shall
apply, that proxy's public statement of acceptance of any version is
permanent authorization for you to choose that version for the
Library.
~~~

### GNU GPL v3 — incorporated full text / LGPL 引用的全文

LGPL v3 incorporates GPL v3 by reference; the following is the verbatim text from the locally installed `/usr/share/common-licenses/GPL-3`. / LGPL v3 引用 GPL v3 条款；以下为本机该文件的完整原文。

~~~text
                    GNU GENERAL PUBLIC LICENSE
                       Version 3, 29 June 2007

 Copyright (C) 2007 Free Software Foundation, Inc. <https://fsf.org/>
 Everyone is permitted to copy and distribute verbatim copies
 of this license document, but changing it is not allowed.

                            Preamble

  The GNU General Public License is a free, copyleft license for
software and other kinds of works.

  The licenses for most software and other practical works are designed
to take away your freedom to share and change the works.  By contrast,
the GNU General Public License is intended to guarantee your freedom to
share and change all versions of a program--to make sure it remains free
software for all its users.  We, the Free Software Foundation, use the
GNU General Public License for most of our software; it applies also to
any other work released this way by its authors.  You can apply it to
your programs, too.

  When we speak of free software, we are referring to freedom, not
price.  Our General Public Licenses are designed to make sure that you
have the freedom to distribute copies of free software (and charge for
them if you wish), that you receive source code or can get it if you
want it, that you can change the software or use pieces of it in new
free programs, and that you know you can do these things.

  To protect your rights, we need to prevent others from denying you
these rights or asking you to surrender the rights.  Therefore, you have
certain responsibilities if you distribute copies of the software, or if
you modify it: responsibilities to respect the freedom of others.

  For example, if you distribute copies of such a program, whether
gratis or for a fee, you must pass on to the recipients the same
freedoms that you received.  You must make sure that they, too, receive
or can get the source code.  And you must show them these terms so they
know their rights.

  Developers that use the GNU GPL protect your rights with two steps:
(1) assert copyright on the software, and (2) offer you this License
giving you legal permission to copy, distribute and/or modify it.

  For the developers' and authors' protection, the GPL clearly explains
that there is no warranty for this free software.  For both users' and
authors' sake, the GPL requires that modified versions be marked as
changed, so that their problems will not be attributed erroneously to
authors of previous versions.

  Some devices are designed to deny users access to install or run
modified versions of the software inside them, although the manufacturer
can do so.  This is fundamentally incompatible with the aim of
protecting users' freedom to change the software.  The systematic
pattern of such abuse occurs in the area of products for individuals to
use, which is precisely where it is most unacceptable.  Therefore, we
have designed this version of the GPL to prohibit the practice for those
products.  If such problems arise substantially in other domains, we
stand ready to extend this provision to those domains in future versions
of the GPL, as needed to protect the freedom of users.

  Finally, every program is threatened constantly by software patents.
States should not allow patents to restrict development and use of
software on general-purpose computers, but in those that do, we wish to
avoid the special danger that patents applied to a free program could
make it effectively proprietary.  To prevent this, the GPL assures that
patents cannot be used to render the program non-free.

  The precise terms and conditions for copying, distribution and
modification follow.

                       TERMS AND CONDITIONS

  0. Definitions.

  "This License" refers to version 3 of the GNU General Public License.

  "Copyright" also means copyright-like laws that apply to other kinds of
works, such as semiconductor masks.

  "The Program" refers to any copyrightable work licensed under this
License.  Each licensee is addressed as "you".  "Licensees" and
"recipients" may be individuals or organizations.

  To "modify" a work means to copy from or adapt all or part of the work
in a fashion requiring copyright permission, other than the making of an
exact copy.  The resulting work is called a "modified version" of the
earlier work or a work "based on" the earlier work.

  A "covered work" means either the unmodified Program or a work based
on the Program.

  To "propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy.  Propagation includes copying,
distribution (with or without modification), making available to the
public, and in some countries other activities as well.

  To "convey" a work means any kind of propagation that enables other
parties to make or receive copies.  Mere interaction with a user through
a computer network, with no transfer of a copy, is not conveying.

  An interactive user interface displays "Appropriate Legal Notices"
to the extent that it includes a convenient and prominently visible
feature that (1) displays an appropriate copyright notice, and (2)
tells the user that there is no warranty for the work (except to the
extent that warranties are provided), that licensees may convey the
work under this License, and how to view a copy of this License.  If
the interface presents a list of user commands or options, such as a
menu, a prominent item in the list meets this criterion.

  1. Source Code.

  The "source code" for a work means the preferred form of the work
for making modifications to it.  "Object code" means any non-source
form of a work.

  A "Standard Interface" means an interface that either is an official
standard defined by a recognized standards body, or, in the case of
interfaces specified for a particular programming language, one that
is widely used among developers working in that language.

  The "System Libraries" of an executable work include anything, other
than the work as a whole, that (a) is included in the normal form of
packaging a Major Component, but which is not part of that Major
Component, and (b) serves only to enable use of the work with that
Major Component, or to implement a Standard Interface for which an
implementation is available to the public in source code form.  A
"Major Component", in this context, means a major essential component
(kernel, window system, and so on) of the specific operating system
(if any) on which the executable work runs, or a compiler used to
produce the work, or an object code interpreter used to run it.

  The "Corresponding Source" for a work in object code form means all
the source code needed to generate, install, and (for an executable
work) run the object code and to modify the work, including scripts to
control those activities.  However, it does not include the work's
System Libraries, or general-purpose tools or generally available free
programs which are used unmodified in performing those activities but
which are not part of the work.  For example, Corresponding Source
includes interface definition files associated with source files for
the work, and the source code for shared libraries and dynamically
linked subprograms that the work is specifically designed to require,
such as by intimate data communication or control flow between those
subprograms and other parts of the work.

  The Corresponding Source need not include anything that users
can regenerate automatically from other parts of the Corresponding
Source.

  The Corresponding Source for a work in source code form is that
same work.

  2. Basic Permissions.

  All rights granted under this License are granted for the term of
copyright on the Program, and are irrevocable provided the stated
conditions are met.  This License explicitly affirms your unlimited
permission to run the unmodified Program.  The output from running a
covered work is covered by this License only if the output, given its
content, constitutes a covered work.  This License acknowledges your
rights of fair use or other equivalent, as provided by copyright law.

  You may make, run and propagate covered works that you do not
convey, without conditions so long as your license otherwise remains
in force.  You may convey covered works to others for the sole purpose
of having them make modifications exclusively for you, or provide you
with facilities for running those works, provided that you comply with
the terms of this License in conveying all material for which you do
not control copyright.  Those thus making or running the covered works
for you must do so exclusively on your behalf, under your direction
and control, on terms that prohibit them from making any copies of
your copyrighted material outside their relationship with you.

  Conveying under any other circumstances is permitted solely under
the conditions stated below.  Sublicensing is not allowed; section 10
makes it unnecessary.

  3. Protecting Users' Legal Rights From Anti-Circumvention Law.

  No covered work shall be deemed part of an effective technological
measure under any applicable law fulfilling obligations under article
11 of the WIPO copyright treaty adopted on 20 December 1996, or
similar laws prohibiting or restricting circumvention of such
measures.

  When you convey a covered work, you waive any legal power to forbid
circumvention of technological measures to the extent such circumvention
is effected by exercising rights under this License with respect to
the covered work, and you disclaim any intention to limit operation or
modification of the work as a means of enforcing, against the work's
users, your or third parties' legal rights to forbid circumvention of
technological measures.

  4. Conveying Verbatim Copies.

  You may convey verbatim copies of the Program's source code as you
receive it, in any medium, provided that you conspicuously and
appropriately publish on each copy an appropriate copyright notice;
keep intact all notices stating that this License and any
non-permissive terms added in accord with section 7 apply to the code;
keep intact all notices of the absence of any warranty; and give all
recipients a copy of this License along with the Program.

  You may charge any price or no price for each copy that you convey,
and you may offer support or warranty protection for a fee.

  5. Conveying Modified Source Versions.

  You may convey a work based on the Program, or the modifications to
produce it from the Program, in the form of source code under the
terms of section 4, provided that you also meet all of these conditions:

    a) The work must carry prominent notices stating that you modified
    it, and giving a relevant date.

    b) The work must carry prominent notices stating that it is
    released under this License and any conditions added under section
    7.  This requirement modifies the requirement in section 4 to
    "keep intact all notices".

    c) You must license the entire work, as a whole, under this
    License to anyone who comes into possession of a copy.  This
    License will therefore apply, along with any applicable section 7
    additional terms, to the whole of the work, and all its parts,
    regardless of how they are packaged.  This License gives no
    permission to license the work in any other way, but it does not
    invalidate such permission if you have separately received it.

    d) If the work has interactive user interfaces, each must display
    Appropriate Legal Notices; however, if the Program has interactive
    interfaces that do not display Appropriate Legal Notices, your
    work need not make them do so.

  A compilation of a covered work with other separate and independent
works, which are not by their nature extensions of the covered work,
and which are not combined with it such as to form a larger program,
in or on a volume of a storage or distribution medium, is called an
"aggregate" if the compilation and its resulting copyright are not
used to limit the access or legal rights of the compilation's users
beyond what the individual works permit.  Inclusion of a covered work
in an aggregate does not cause this License to apply to the other
parts of the aggregate.

  6. Conveying Non-Source Forms.

  You may convey a covered work in object code form under the terms
of sections 4 and 5, provided that you also convey the
machine-readable Corresponding Source under the terms of this License,
in one of these ways:

    a) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by the
    Corresponding Source fixed on a durable physical medium
    customarily used for software interchange.

    b) Convey the object code in, or embodied in, a physical product
    (including a physical distribution medium), accompanied by a
    written offer, valid for at least three years and valid for as
    long as you offer spare parts or customer support for that product
    model, to give anyone who possesses the object code either (1) a
    copy of the Corresponding Source for all the software in the
    product that is covered by this License, on a durable physical
    medium customarily used for software interchange, for a price no
    more than your reasonable cost of physically performing this
    conveying of source, or (2) access to copy the
    Corresponding Source from a network server at no charge.

    c) Convey individual copies of the object code with a copy of the
    written offer to provide the Corresponding Source.  This
    alternative is allowed only occasionally and noncommercially, and
    only if you received the object code with such an offer, in accord
    with subsection 6b.

    d) Convey the object code by offering access from a designated
    place (gratis or for a charge), and offer equivalent access to the
    Corresponding Source in the same way through the same place at no
    further charge.  You need not require recipients to copy the
    Corresponding Source along with the object code.  If the place to
    copy the object code is a network server, the Corresponding Source
    may be on a different server (operated by you or a third party)
    that supports equivalent copying facilities, provided you maintain
    clear directions next to the object code saying where to find the
    Corresponding Source.  Regardless of what server hosts the
    Corresponding Source, you remain obligated to ensure that it is
    available for as long as needed to satisfy these requirements.

    e) Convey the object code using peer-to-peer transmission, provided
    you inform other peers where the object code and Corresponding
    Source of the work are being offered to the general public at no
    charge under subsection 6d.

  A separable portion of the object code, whose source code is excluded
from the Corresponding Source as a System Library, need not be
included in conveying the object code work.

  A "User Product" is either (1) a "consumer product", which means any
tangible personal property which is normally used for personal, family,
or household purposes, or (2) anything designed or sold for incorporation
into a dwelling.  In determining whether a product is a consumer product,
doubtful cases shall be resolved in favor of coverage.  For a particular
product received by a particular user, "normally used" refers to a
typical or common use of that class of product, regardless of the status
of the particular user or of the way in which the particular user
actually uses, or expects or is expected to use, the product.  A product
is a consumer product regardless of whether the product has substantial
commercial, industrial or non-consumer uses, unless such uses represent
the only significant mode of use of the product.

  "Installation Information" for a User Product means any methods,
procedures, authorization keys, or other information required to install
and execute modified versions of a covered work in that User Product from
a modified version of its Corresponding Source.  The information must
suffice to ensure that the continued functioning of the modified object
code is in no case prevented or interfered with solely because
modification has been made.

  If you convey an object code work under this section in, or with, or
specifically for use in, a User Product, and the conveying occurs as
part of a transaction in which the right of possession and use of the
User Product is transferred to the recipient in perpetuity or for a
fixed term (regardless of how the transaction is characterized), the
Corresponding Source conveyed under this section must be accompanied
by the Installation Information.  But this requirement does not apply
if neither you nor any third party retains the ability to install
modified object code on the User Product (for example, the work has
been installed in ROM).

  The requirement to provide Installation Information does not include a
requirement to continue to provide support service, warranty, or updates
for a work that has been modified or installed by the recipient, or for
the User Product in which it has been modified or installed.  Access to a
network may be denied when the modification itself materially and
adversely affects the operation of the network or violates the rules and
protocols for communication across the network.

  Corresponding Source conveyed, and Installation Information provided,
in accord with this section must be in a format that is publicly
documented (and with an implementation available to the public in
source code form), and must require no special password or key for
unpacking, reading or copying.

  7. Additional Terms.

  "Additional permissions" are terms that supplement the terms of this
License by making exceptions from one or more of its conditions.
Additional permissions that are applicable to the entire Program shall
be treated as though they were included in this License, to the extent
that they are valid under applicable law.  If additional permissions
apply only to part of the Program, that part may be used separately
under those permissions, but the entire Program remains governed by
this License without regard to the additional permissions.

  When you convey a copy of a covered work, you may at your option
remove any additional permissions from that copy, or from any part of
it.  (Additional permissions may be written to require their own
removal in certain cases when you modify the work.)  You may place
additional permissions on material, added by you to a covered work,
for which you have or can give appropriate copyright permission.

  Notwithstanding any other provision of this License, for material you
add to a covered work, you may (if authorized by the copyright holders of
that material) supplement the terms of this License with terms:

    a) Disclaiming warranty or limiting liability differently from the
    terms of sections 15 and 16 of this License; or

    b) Requiring preservation of specified reasonable legal notices or
    author attributions in that material or in the Appropriate Legal
    Notices displayed by works containing it; or

    c) Prohibiting misrepresentation of the origin of that material, or
    requiring that modified versions of such material be marked in
    reasonable ways as different from the original version; or

    d) Limiting the use for publicity purposes of names of licensors or
    authors of the material; or

    e) Declining to grant rights under trademark law for use of some
    trade names, trademarks, or service marks; or

    f) Requiring indemnification of licensors and authors of that
    material by anyone who conveys the material (or modified versions of
    it) with contractual assumptions of liability to the recipient, for
    any liability that these contractual assumptions directly impose on
    those licensors and authors.

  All other non-permissive additional terms are considered "further
restrictions" within the meaning of section 10.  If the Program as you
received it, or any part of it, contains a notice stating that it is
governed by this License along with a term that is a further
restriction, you may remove that term.  If a license document contains
a further restriction but permits relicensing or conveying under this
License, you may add to a covered work material governed by the terms
of that license document, provided that the further restriction does
not survive such relicensing or conveying.

  If you add terms to a covered work in accord with this section, you
must place, in the relevant source files, a statement of the
additional terms that apply to those files, or a notice indicating
where to find the applicable terms.

  Additional terms, permissive or non-permissive, may be stated in the
form of a separately written license, or stated as exceptions;
the above requirements apply either way.

  8. Termination.

  You may not propagate or modify a covered work except as expressly
provided under this License.  Any attempt otherwise to propagate or
modify it is void, and will automatically terminate your rights under
this License (including any patent licenses granted under the third
paragraph of section 11).

  However, if you cease all violation of this License, then your
license from a particular copyright holder is reinstated (a)
provisionally, unless and until the copyright holder explicitly and
finally terminates your license, and (b) permanently, if the copyright
holder fails to notify you of the violation by some reasonable means
prior to 60 days after the cessation.

  Moreover, your license from a particular copyright holder is
reinstated permanently if the copyright holder notifies you of the
violation by some reasonable means, this is the first time you have
received notice of violation of this License (for any work) from that
copyright holder, and you cure the violation prior to 30 days after
your receipt of the notice.

  Termination of your rights under this section does not terminate the
licenses of parties who have received copies or rights from you under
this License.  If your rights have been terminated and not permanently
reinstated, you do not qualify to receive new licenses for the same
material under section 10.

  9. Acceptance Not Required for Having Copies.

  You are not required to accept this License in order to receive or
run a copy of the Program.  Ancillary propagation of a covered work
occurring solely as a consequence of using peer-to-peer transmission
to receive a copy likewise does not require acceptance.  However,
nothing other than this License grants you permission to propagate or
modify any covered work.  These actions infringe copyright if you do
not accept this License.  Therefore, by modifying or propagating a
covered work, you indicate your acceptance of this License to do so.

  10. Automatic Licensing of Downstream Recipients.

  Each time you convey a covered work, the recipient automatically
receives a license from the original licensors, to run, modify and
propagate that work, subject to this License.  You are not responsible
for enforcing compliance by third parties with this License.

  An "entity transaction" is a transaction transferring control of an
organization, or substantially all assets of one, or subdividing an
organization, or merging organizations.  If propagation of a covered
work results from an entity transaction, each party to that
transaction who receives a copy of the work also receives whatever
licenses to the work the party's predecessor in interest had or could
give under the previous paragraph, plus a right to possession of the
Corresponding Source of the work from the predecessor in interest, if
the predecessor has it or can get it with reasonable efforts.

  You may not impose any further restrictions on the exercise of the
rights granted or affirmed under this License.  For example, you may
not impose a license fee, royalty, or other charge for exercise of
rights granted under this License, and you may not initiate litigation
(including a cross-claim or counterclaim in a lawsuit) alleging that
any patent claim is infringed by making, using, selling, offering for
sale, or importing the Program or any portion of it.

  11. Patents.

  A "contributor" is a copyright holder who authorizes use under this
License of the Program or a work on which the Program is based.  The
work thus licensed is called the contributor's "contributor version".

  A contributor's "essential patent claims" are all patent claims
owned or controlled by the contributor, whether already acquired or
hereafter acquired, that would be infringed by some manner, permitted
by this License, of making, using, or selling its contributor version,
but do not include claims that would be infringed only as a
consequence of further modification of the contributor version.  For
purposes of this definition, "control" includes the right to grant
patent sublicenses in a manner consistent with the requirements of
this License.

  Each contributor grants you a non-exclusive, worldwide, royalty-free
patent license under the contributor's essential patent claims, to
make, use, sell, offer for sale, import and otherwise run, modify and
propagate the contents of its contributor version.

  In the following three paragraphs, a "patent license" is any express
agreement or commitment, however denominated, not to enforce a patent
(such as an express permission to practice a patent or covenant not to
sue for patent infringement).  To "grant" such a patent license to a
party means to make such an agreement or commitment not to enforce a
patent against the party.

  If you convey a covered work, knowingly relying on a patent license,
and the Corresponding Source of the work is not available for anyone
to copy, free of charge and under the terms of this License, through a
publicly available network server or other readily accessible means,
then you must either (1) cause the Corresponding Source to be so
available, or (2) arrange to deprive yourself of the benefit of the
patent license for this particular work, or (3) arrange, in a manner
consistent with the requirements of this License, to extend the patent
license to downstream recipients.  "Knowingly relying" means you have
actual knowledge that, but for the patent license, your conveying the
covered work in a country, or your recipient's use of the covered work
in a country, would infringe one or more identifiable patents in that
country that you have reason to believe are valid.

  If, pursuant to or in connection with a single transaction or
arrangement, you convey, or propagate by procuring conveyance of, a
covered work, and grant a patent license to some of the parties
receiving the covered work authorizing them to use, propagate, modify
or convey a specific copy of the covered work, then the patent license
you grant is automatically extended to all recipients of the covered
work and works based on it.

  A patent license is "discriminatory" if it does not include within
the scope of its coverage, prohibits the exercise of, or is
conditioned on the non-exercise of one or more of the rights that are
specifically granted under this License.  You may not convey a covered
work if you are a party to an arrangement with a third party that is
in the business of distributing software, under which you make payment
to the third party based on the extent of your activity of conveying
the work, and under which the third party grants, to any of the
parties who would receive the covered work from you, a discriminatory
patent license (a) in connection with copies of the covered work
conveyed by you (or copies made from those copies), or (b) primarily
for and in connection with specific products or compilations that
contain the covered work, unless you entered into that arrangement,
or that patent license was granted, prior to 28 March 2007.

  Nothing in this License shall be construed as excluding or limiting
any implied license or other defenses to infringement that may
otherwise be available to you under applicable patent law.

  12. No Surrender of Others' Freedom.

  If conditions are imposed on you (whether by court order, agreement or
otherwise) that contradict the conditions of this License, they do not
excuse you from the conditions of this License.  If you cannot convey a
covered work so as to satisfy simultaneously your obligations under this
License and any other pertinent obligations, then as a consequence you may
not convey it at all.  For example, if you agree to terms that obligate you
to collect a royalty for further conveying from those to whom you convey
the Program, the only way you could satisfy both those terms and this
License would be to refrain entirely from conveying the Program.

  13. Use with the GNU Affero General Public License.

  Notwithstanding any other provision of this License, you have
permission to link or combine any covered work with a work licensed
under version 3 of the GNU Affero General Public License into a single
combined work, and to convey the resulting work.  The terms of this
License will continue to apply to the part which is the covered work,
but the special requirements of the GNU Affero General Public License,
section 13, concerning interaction through a network will apply to the
combination as such.

  14. Revised Versions of this License.

  The Free Software Foundation may publish revised and/or new versions of
the GNU General Public License from time to time.  Such new versions will
be similar in spirit to the present version, but may differ in detail to
address new problems or concerns.

  Each version is given a distinguishing version number.  If the
Program specifies that a certain numbered version of the GNU General
Public License "or any later version" applies to it, you have the
option of following the terms and conditions either of that numbered
version or of any later version published by the Free Software
Foundation.  If the Program does not specify a version number of the
GNU General Public License, you may choose any version ever published
by the Free Software Foundation.

  If the Program specifies that a proxy can decide which future
versions of the GNU General Public License can be used, that proxy's
public statement of acceptance of a version permanently authorizes you
to choose that version for the Program.

  Later license versions may give you additional or different
permissions.  However, no additional obligations are imposed on any
author or copyright holder as a result of your choosing to follow a
later version.

  15. Disclaimer of Warranty.

  THERE IS NO WARRANTY FOR THE PROGRAM, TO THE EXTENT PERMITTED BY
APPLICABLE LAW.  EXCEPT WHEN OTHERWISE STATED IN WRITING THE COPYRIGHT
HOLDERS AND/OR OTHER PARTIES PROVIDE THE PROGRAM "AS IS" WITHOUT WARRANTY
OF ANY KIND, EITHER EXPRESSED OR IMPLIED, INCLUDING, BUT NOT LIMITED TO,
THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE.  THE ENTIRE RISK AS TO THE QUALITY AND PERFORMANCE OF THE PROGRAM
IS WITH YOU.  SHOULD THE PROGRAM PROVE DEFECTIVE, YOU ASSUME THE COST OF
ALL NECESSARY SERVICING, REPAIR OR CORRECTION.

  16. Limitation of Liability.

  IN NO EVENT UNLESS REQUIRED BY APPLICABLE LAW OR AGREED TO IN WRITING
WILL ANY COPYRIGHT HOLDER, OR ANY OTHER PARTY WHO MODIFIES AND/OR CONVEYS
THE PROGRAM AS PERMITTED ABOVE, BE LIABLE TO YOU FOR DAMAGES, INCLUDING ANY
GENERAL, SPECIAL, INCIDENTAL OR CONSEQUENTIAL DAMAGES ARISING OUT OF THE
USE OR INABILITY TO USE THE PROGRAM (INCLUDING BUT NOT LIMITED TO LOSS OF
DATA OR DATA BEING RENDERED INACCURATE OR LOSSES SUSTAINED BY YOU OR THIRD
PARTIES OR A FAILURE OF THE PROGRAM TO OPERATE WITH ANY OTHER PROGRAMS),
EVEN IF SUCH HOLDER OR OTHER PARTY HAS BEEN ADVISED OF THE POSSIBILITY OF
SUCH DAMAGES.

  17. Interpretation of Sections 15 and 16.

  If the disclaimer of warranty and limitation of liability provided
above cannot be given local legal effect according to their terms,
reviewing courts shall apply local law that most closely approximates
an absolute waiver of all civil liability in connection with the
Program, unless a warranty or assumption of liability accompanies a
copy of the Program in return for a fee.

                     END OF TERMS AND CONDITIONS

            How to Apply These Terms to Your New Programs

  If you develop a new program, and you want it to be of the greatest
possible use to the public, the best way to achieve this is to make it
free software which everyone can redistribute and change under these terms.

  To do so, attach the following notices to the program.  It is safest
to attach them to the start of each source file to most effectively
state the exclusion of warranty; and each file should have at least
the "copyright" line and a pointer to where the full notice is found.

    <one line to give the program's name and a brief idea of what it does.>
    Copyright (C) <year>  <name of author>

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.

Also add information on how to contact you by electronic and paper mail.

  If the program does terminal interaction, make it output a short
notice like this when it starts in an interactive mode:

    <program>  Copyright (C) <year>  <name of author>
    This program comes with ABSOLUTELY NO WARRANTY; for details type `show w'.
    This is free software, and you are welcome to redistribute it
    under certain conditions; type `show c' for details.

The hypothetical commands `show w' and `show c' should show the appropriate
parts of the General Public License.  Of course, your program's commands
might be different; for a GUI interface, you would use an "about box".

  You should also get your employer (if you work as a programmer) or school,
if any, to sign a "copyright disclaimer" for the program, if necessary.
For more information on this, and how to apply and follow the GNU GPL, see
<https://www.gnu.org/licenses/>.

  The GNU General Public License does not permit incorporating your program
into proprietary programs.  If your program is a subroutine library, you
may consider it more useful to permit linking proprietary applications with
the library.  If this is what you want to do, use the GNU Lesser General
Public License instead of this License.  But first, please read
<https://www.gnu.org/licenses/why-not-lgpl.html>.
~~~

<a id="provenance"></a>

## 来源登记 / Provenance

Scope: the Windows x64 release candidate's file list and available local source and history. No network was used. Similarity, an endpoint URL, or a package-level license does not prove copying, authorship, or redistribution permission. / 范围：Windows x64 候选包实际文件清单及现存本地源码和记录。全程离线；相似结构、服务 URL 或包级许可证不能单独证明复制、权属或分发许可。

### 1. 随包的 npm 依赖 / Bundled npm dependencies

See the [generated dependency inventory](#generated-dependency-inventory) below: **181 package instances, 177 distinct name/version pairs and 64 distinct available license/notice texts** in this local candidate. The inventory is grouped by package-declared license and reproduces the available original texts. Missing texts listed there are **需人工确认 / Hold for manual review**; a declared license is not its text. Before distribution, regenerate the inventory against the final artifact and preserve this supplement. / 本机候选包自动清单包含 **181 个实例、177 个包名版本组合、64 份去重后的可用许可/声明原文**；以包声明许可分组并附可取得的全文。其列出的缺失原文均需人工确认，发布前应按最终包重生成清单并保留本补充。

### 2. 随包的第三方资源 / Bundled third-party resources

Paths below are package-relative. The file list contains no standalone fonts, project icon files, or image/audio test fixtures. The project's inline Local API page is recorded in C07. A hold is not permission to distribute. / 路径相对发行包根目录；扫描的候选包未发现独立字体、项目图标或图片／音频测试夹具；项目内嵌的本机 API 页面见 C07。标「需人工确认」者不默认放行。

| ID | File / 文件 | Origin / 来源 | License / 许可 | Distribution / 是否可分发 |
| --- | --- | --- | --- | --- |
| R01 | `vendor/kernel/node_modules/@anthropic-ai/sdk/.github/logo.svg` | Anthropic SDK TypeScript repository; logo | SDK declares MIT; no separate logo permission evidenced | 需人工确认，暂不放行 / Hold for manual review；无适用授权则排除图标 |
| R02 | `vendor/kernel/node_modules/@mixmark-io/domino/test/fixture/doc.html` | Domino fixture; filler text origin not evidenced | Package BSD-2-Clause does not demonstrate rights to unidentified material | 来源不明，发布前需替换或删除 / Unknown origin: replace or remove before release |
| R03 | `vendor/kernel/node_modules/@mixmark-io/domino/test/fixture/jquery-1.9.1.js` | jQuery 1.9.1, including Sizzle (file header) | MIT per file header; jQuery Foundation and contributors | 需人工确认，暂不放行 / Hold for manual review；保留原署名并补对应 MIT 原文，或排除 |
| R03 | `vendor/kernel/node_modules/@mixmark-io/domino/test/fixture/jquery-2.2.0.js` | jQuery 2.2.0, including Sizzle (file header) | MIT per file header; jQuery Foundation and contributors | 需人工确认，暂不放行 / Hold for manual review；保留原署名并补对应 MIT 原文，或排除 |
| R04 | `vendor/kernel/node_modules/@mixmark-io/domino/test/html5lib-tests.json` | `html5lib/html5lib-tests` tree-construction files (Domino `test/parsing.js`) | Exact upstream snapshot and notice not confirmed | 需人工确认，暂不放行 / Hold for manual review；补准确许可或排除 |
| R05 | `vendor/kernel/node_modules/@mixmark-io/domino/test/web-platform-blocklist.json` | Domino list referring to Web Platform Tests | Domino BSD-2-Clause at package level; scope for any upstream extracts unverified | 需人工确认，暂不放行 / Hold for manual review；复核或排除 |
| R06 | `vendor/kernel/node_modules/bignumber.js/doc/API.html` | bignumber.js documentation by M. Mclaughlin | MIT, package `LICENCE.md` | 可，保留原声明 / Yes, with original notices |
| R07 | `vendor/kernel/node_modules/tslib/tslib.es6.html` | Microsoft tslib | 0BSD, package `LICENSE.txt` | 可，保留原声明 / Yes, with original notices |
| R07 | `vendor/kernel/node_modules/tslib/tslib.html` | Microsoft tslib | 0BSD, package `LICENSE.txt` | 可，保留原声明 / Yes, with original notices |
| R08 | `vendor/kernel/node_modules/retry/example/dns.js` | node-retry by Tim Koschützki / contributors | MIT, package `License` | 可，保留原声明 / Yes, with original notices |
| R08 | `vendor/kernel/node_modules/retry/example/stop.js` | node-retry by Tim Koschützki / contributors | MIT, package `License` | 可，保留原声明 / Yes, with original notices |
| R09 | `vendor/kernel/node_modules/@protobufjs/fetch/tests/data/file.txt` | protobuf.js fetch test, package-local placeholder | BSD-3-Clause, package `LICENSE` | 可，保留原声明 / Yes, with original notices |
| R09 | `vendor/kernel/node_modules/@protobufjs/utf8/tests/data/surrogate_pair_bug.txt` | protobuf.js UTF-8 regression fixture | BSD-3-Clause, package `LICENSE` | 可，保留原声明 / Yes, with original notices |
| R10 | `vendor/kernel/node_modules/@protobufjs/utf8/tests/data/utf8.txt` | Markus Kuhn UTF-8 sample, 2002-07-25 (file header) | CC BY per file header; exact version and full terms not established | 需人工确认，暂不放行 / Hold for manual review；核实条款并落实署名或排除 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/api/annotations.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/api/http.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/protobuf/api.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/protobuf/descriptor.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/protobuf/source_context.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R11 | `vendor/kernel/node_modules/protobufjs/google/protobuf/type.proto` | Google protocol definitions as bundled by Protobuf.js; exact upstream revision unverified | Protobuf.js declares BSD-3-Clause; original terms and notices unverified | 需人工确认，暂不放行 / Hold for manual review；对照准确上游版本 |
| R12 | `vendor/kernel/node_modules/@img/sharp-wasm32/lib/sharp-wasm32-0.35.5.node.js` | Sharp / libvips prebuilds; see [LGPL section](#lgpl-30-or-later-components) | Package license expressions above | 需人工确认，暂不放行 / Hold for manual review；确认对应源码和适用的 WASM 重组义务 |
| R12 | `vendor/kernel/node_modules/@img/sharp-wasm32/lib/sharp-wasm32-0.35.5.node.wasm` | Sharp / libvips prebuilds; see [LGPL section](#lgpl-30-or-later-components) | Package license expressions above | 需人工确认，暂不放行 / Hold for manual review；确认对应源码和适用的 WASM 重组义务 |
| R12 | `vendor/kernel/node_modules/@img/sharp-win32-x64/lib/libvips-42.dll` | Sharp / libvips prebuilds; see [LGPL section](#lgpl-30-or-later-components) | Package license expressions above | 需人工确认，暂不放行 / Hold for manual review；确认对应源码和适用的 WASM 重组义务 |
| R12 | `vendor/kernel/node_modules/@img/sharp-win32-x64/lib/libvips-cpp-8.18.7.dll` | Sharp / libvips prebuilds; see [LGPL section](#lgpl-30-or-later-components) | Package license expressions above | 需人工确认，暂不放行 / Hold for manual review；确认对应源码和适用的 WASM 重组义务 |
| R12 | `vendor/kernel/node_modules/@img/sharp-win32-x64/lib/sharp-win32-x64-0.35.5.node` | Sharp / libvips prebuilds; see [LGPL section](#lgpl-30-or-later-components) | Package license expressions above | 需人工确认，暂不放行 / Hold for manual review；确认对应源码和适用的 WASM 重组义务 |
| R13 | `vendor/kernel/node_modules/@koromix/koffi-win32-x64/win32_x64/koffi.node` | Koromix Koffi Windows prebuild | MIT declaration; native package-specific text missing | 需人工确认，暂不放行 / Hold for manual review；核实同版本主包文本是否适用 |
| R14 | `vendor/kernel/node_modules/node-addon-require-builtin-win32-x64-msvc/prebuilt/win32-x64-msvc-napi-v9.node` | DeepSeek Harness native prebuild | MIT, package `LICENSE` | 可，保留原声明 / Yes, with original notices |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/domino.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/index.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/parsing.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/tools/update-entities.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/tools/update-html5lib-tests.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/web-platform-tests.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R15 | `vendor/kernel/node_modules/@mixmark-io/domino/test/xss.js` | Domino test harness/support path; some files cite issue fixtures | Domino BSD-2-Clause at package level; rights to separately borrowed snippets unverified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/aspromise/tests/index.js` | `@protobufjs/aspromise` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/base64/tests/index.js` | `@protobufjs/base64` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/codegen/tests/index.js` | `@protobufjs/codegen` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/eventemitter/tests/index.js` | `@protobufjs/eventemitter` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/fetch/tests/index.js` | `@protobufjs/fetch` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/float/tests/index.js` | `@protobufjs/float` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/path/tests/index.js` | `@protobufjs/path` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/pool/tests/index.js` | `@protobufjs/pool` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/@protobufjs/utf8/tests/index.js` | `@protobufjs/utf8` upstream test/support path | `BSD-3-Clause` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/cjs/test/test.getch.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/cjs/test/test.index.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/cjs/test/test.retry.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/esm/test/test.getch.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/esm/test/test.index.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/gaxios/build/esm/test/test.retry.js` | `gaxios` upstream test/support path | `Apache-2.0` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |
| R16 | `vendor/kernel/node_modules/isexe/test/basic.js` | `isexe` upstream test/support path | `ISC` at package level; separate fixture rights not verified | 需人工确认，暂不放行 / Hold for manual review；优先排除非运行期测试 |

#### R17. Domino W3C/NIST suite / DOM 测试套件

The `@mixmark-io/domino` dependency contains **947** files in `test/w3c/`. Its README identifies the [W3C DOM Test Suites](http://www.w3.org/DOM/Test/); the suite also includes NIST-labelled HTML fixtures. Do not apply the Domino package license to these files by default. / Domino 带入 947 个 W3C/NIST 测试套件文件，不能默认用 Domino 的包许可覆盖它们。

- **R17a — 873 files with a W3C notice:** Origin: W3C DOM Test Suite imported through Domino. License: file notices identify the [W3C Software License](http://www.w3.org/Consortium/Legal/2002/copyright-software-20021231). Distribution: **需人工确认 / Hold** pending preservation of the original notices and applicable full terms, or exclude the files before release.
- **R17b — 74 other files:** Origin: imported via Domino, but file-level origin and terms are not established. License: unverified. Distribution: **来源不明，发布前需替换或删除 / Unknown file-level origin: replace or remove before release** unless cleared. A NIST label or an adjacent W3C file does not establish the license of an HTML fixture.

<details>
<summary>R17a — 873 individual filenames, relative to vendor/kernel/node_modules/@mixmark-io/domino/test/w3c/</summary>

~~~text
level1/core/documentgetdoctypenodtd.js
level1/core/documentinvalidcharacterexceptioncreatepi.js
level1/core/documentinvalidcharacterexceptioncreatepi1.js
level1/core/hc_characterdataappenddata.js
level1/core/hc_characterdataappenddatagetdata.js
level1/core/hc_characterdatadeletedatabegining.js
level1/core/hc_characterdatadeletedataend.js
level1/core/hc_characterdatadeletedataexceedslength.js
level1/core/hc_characterdatadeletedatagetlengthanddata.js
level1/core/hc_characterdatadeletedatamiddle.js
level1/core/hc_characterdatagetdata.js
level1/core/hc_characterdatagetlength.js
level1/core/hc_characterdataindexsizeerrdeletedatacountnegative.js
level1/core/hc_characterdataindexsizeerrdeletedataoffsetgreater.js
level1/core/hc_characterdataindexsizeerrdeletedataoffsetnegative.js
level1/core/hc_characterdataindexsizeerrinsertdataoffsetgreater.js
level1/core/hc_characterdataindexsizeerrinsertdataoffsetnegative.js
level1/core/hc_characterdataindexsizeerrreplacedatacountnegative.js
level1/core/hc_characterdataindexsizeerrreplacedataoffsetgreater.js
level1/core/hc_characterdataindexsizeerrreplacedataoffsetnegative.js
level1/core/hc_characterdataindexsizeerrsubstringcountnegative.js
level1/core/hc_characterdataindexsizeerrsubstringnegativeoffset.js
level1/core/hc_characterdataindexsizeerrsubstringoffsetgreater.js
level1/core/hc_characterdatainsertdatabeginning.js
level1/core/hc_characterdatainsertdataend.js
level1/core/hc_characterdatainsertdatamiddle.js
level1/core/hc_characterdatareplacedatabegining.js
level1/core/hc_characterdatareplacedataend.js
level1/core/hc_characterdatareplacedataexceedslengthofarg.js
level1/core/hc_characterdatareplacedataexceedslengthofdata.js
level1/core/hc_characterdatareplacedatamiddle.js
level1/core/hc_characterdatasetnodevalue.js
level1/core/hc_characterdatasubstringexceedsvalue.js
level1/core/hc_characterdatasubstringvalue.js
level1/core/hc_commentgetcomment.js
level1/core/hc_documentcreatecomment.js
level1/core/hc_documentcreatedocumentfragment.js
level1/core/hc_documentcreateelement.js
level1/core/hc_documentcreateelementcasesensitive.js
level1/core/hc_documentcreatetextnode.js
level1/core/hc_documentgetdoctype.js
level1/core/hc_documentgetelementsbytagnamelength.js
level1/core/hc_documentgetelementsbytagnametotallength.js
level1/core/hc_documentgetelementsbytagnamevalue.js
level1/core/hc_documentgetimplementation.js
level1/core/hc_documentgetrootnode.js
level1/core/hc_documentinvalidcharacterexceptioncreateelement.js
level1/core/hc_documentinvalidcharacterexceptioncreateelement1.js
level1/core/hc_domimplementationfeaturenoversion.js
level1/core/hc_domimplementationfeaturenull.js
level1/core/hc_domimplementationfeaturexml.js
level1/core/hc_elementaddnewattribute.js
level1/core/hc_elementchangeattributevalue.js
level1/core/hc_elementgetelementsbytagname.js
level1/core/hc_elementgetelementsbytagnameaccessnodelist.js
level1/core/hc_elementgetelementsbytagnamenomatch.js
level1/core/hc_elementgetelementsbytagnamespecialvalue.js
level1/core/hc_elementgettagname.js
level1/core/hc_elementinvalidcharacterexception.js
level1/core/hc_elementinvalidcharacterexception1.js
level1/core/hc_elementnormalize.js
level1/core/hc_elementremoveattribute.js
level1/core/hc_elementretrieveallattributes.js
level1/core/hc_elementretrieveattrvalue.js
level1/core/hc_elementretrievetagname.js
level1/core/hc_entitiesremovenameditem1.js
level1/core/hc_entitiessetnameditem1.js
level1/core/hc_namednodemapchildnoderange.js
level1/core/hc_namednodemapnumberofnodes.js
level1/core/hc_nodeappendchild.js
level1/core/hc_nodeappendchildchildexists.js
level1/core/hc_nodeappendchilddocfragment.js
level1/core/hc_nodeappendchildgetnodename.js
level1/core/hc_nodeappendchildnewchilddiffdocument.js
level1/core/hc_nodeappendchildnodeancestor.js
level1/core/hc_nodeattributenodeattribute.js
level1/core/hc_nodechildnodes.js
level1/core/hc_nodechildnodesappendchild.js
level1/core/hc_nodechildnodesempty.js
level1/core/hc_nodecloneattributescopied.js
level1/core/hc_nodeclonefalsenocopytext.js
level1/core/hc_nodeclonegetparentnull.js
level1/core/hc_nodeclonenodefalse.js
level1/core/hc_nodeclonenodetrue.js
level1/core/hc_nodeclonetruecopytext.js
level1/core/hc_nodecommentnodeattributes.js
level1/core/hc_nodecommentnodename.js
level1/core/hc_nodecommentnodetype.js
level1/core/hc_nodecommentnodevalue.js
level1/core/hc_nodedocumentfragmentnodename.js
level1/core/hc_nodedocumentfragmentnodetype.js
level1/core/hc_nodedocumentfragmentnodevalue.js
level1/core/hc_nodedocumentnodeattribute.js
level1/core/hc_nodedocumentnodename.js
level1/core/hc_nodedocumentnodetype.js
level1/core/hc_nodedocumentnodevalue.js
level1/core/hc_nodeelementnodeattributes.js
level1/core/hc_nodeelementnodename.js
level1/core/hc_nodeelementnodetype.js
level1/core/hc_nodeelementnodevalue.js
level1/core/hc_nodegetfirstchild.js
level1/core/hc_nodegetfirstchildnull.js
level1/core/hc_nodegetlastchild.js
level1/core/hc_nodegetlastchildnull.js
level1/core/hc_nodegetnextsibling.js
level1/core/hc_nodegetnextsiblingnull.js
level1/core/hc_nodegetownerdocument.js
level1/core/hc_nodegetownerdocumentnull.js
level1/core/hc_nodegetprevioussibling.js
level1/core/hc_nodegetprevioussiblingnull.js
level1/core/hc_nodehaschildnodes.js
level1/core/hc_nodehaschildnodesfalse.js
level1/core/hc_nodeinsertbefore.js
level1/core/hc_nodeinsertbeforedocfragment.js
level1/core/hc_nodeinsertbeforenewchilddiffdocument.js
level1/core/hc_nodeinsertbeforenewchildexists.js
level1/core/hc_nodeinsertbeforenodeancestor.js
level1/core/hc_nodeinsertbeforenodename.js
level1/core/hc_nodeinsertbeforerefchildnonexistent.js
level1/core/hc_nodeinsertbeforerefchildnull.js
level1/core/hc_nodelistindexequalzero.js
level1/core/hc_nodelistindexgetlength.js
level1/core/hc_nodelistindexgetlengthofemptylist.js
level1/core/hc_nodelistindexnotzero.js
level1/core/hc_nodelistreturnfirstitem.js
level1/core/hc_nodelistreturnlastitem.js
level1/core/hc_nodelisttraverselist.js
level1/core/hc_nodeparentnode.js
level1/core/hc_nodeparentnodenull.js
level1/core/hc_noderemovechild.js
level1/core/hc_noderemovechildgetnodename.js
level1/core/hc_noderemovechildnode.js
level1/core/hc_noderemovechildoldchildnonexistent.js
level1/core/hc_nodereplacechild.js
level1/core/hc_nodereplacechildnewchilddiffdocument.js
level1/core/hc_nodereplacechildnewchildexists.js
level1/core/hc_nodereplacechildnodeancestor.js
level1/core/hc_nodereplacechildnodename.js
level1/core/hc_nodereplacechildoldchildnonexistent.js
level1/core/hc_nodetextnodeattribute.js
level1/core/hc_nodetextnodename.js
level1/core/hc_nodetextnodetype.js
level1/core/hc_nodetextnodevalue.js
level1/core/hc_nodevalue01.js
level1/core/hc_nodevalue02.js
level1/core/hc_nodevalue04.js
level1/core/hc_nodevalue05.js
level1/core/hc_nodevalue06.js
level1/core/hc_nodevalue07.js
level1/core/hc_nodevalue08.js
level1/core/hc_notationsremovenameditem1.js
level1/core/hc_notationssetnameditem1.js
level1/core/hc_textindexsizeerrnegativeoffset.js
level1/core/hc_textindexsizeerroffsetoutofbounds.js
level1/core/hc_textparseintolistofelements.js
level1/core/hc_textsplittextfour.js
level1/core/hc_textsplittextone.js
level1/core/hc_textsplittextthree.js
level1/core/hc_textsplittexttwo.js
level1/core/hc_textwithnomarkup.js
level1/core/obsolete/documentinvalidcharacterexceptioncreateentref.js
level1/core/obsolete/documentinvalidcharacterexceptioncreateentref1.js
level1/core/obsolete/hc_attrappendchild1.js
level1/core/obsolete/hc_attrappendchild2.js
level1/core/obsolete/hc_attrappendchild3.js
level1/core/obsolete/hc_attrappendchild4.js
level1/core/obsolete/hc_attrappendchild5.js
level1/core/obsolete/hc_attrappendchild6.js
level1/core/obsolete/hc_attrchildnodes1.js
level1/core/obsolete/hc_attrchildnodes2.js
level1/core/obsolete/hc_attrclonenode1.js
level1/core/obsolete/hc_attrcreatedocumentfragment.js
level1/core/obsolete/hc_attrcreatetextnode.js
level1/core/obsolete/hc_attrcreatetextnode2.js
level1/core/obsolete/hc_attreffectivevalue.js
level1/core/obsolete/hc_attrfirstchild.js
level1/core/obsolete/hc_attrgetvalue1.js
level1/core/obsolete/hc_attrgetvalue2.js
level1/core/obsolete/hc_attrhaschildnodes.js
level1/core/obsolete/hc_attrinsertbefore1.js
level1/core/obsolete/hc_attrinsertbefore2.js
level1/core/obsolete/hc_attrinsertbefore3.js
level1/core/obsolete/hc_attrinsertbefore4.js
level1/core/obsolete/hc_attrinsertbefore5.js
level1/core/obsolete/hc_attrinsertbefore6.js
level1/core/obsolete/hc_attrinsertbefore7.js
level1/core/obsolete/hc_attrlastchild.js
level1/core/obsolete/hc_attrname.js
level1/core/obsolete/hc_attrnextsiblingnull.js
level1/core/obsolete/hc_attrnormalize.js
level1/core/obsolete/hc_attrparentnodenull.js
level1/core/obsolete/hc_attrprevioussiblingnull.js
level1/core/obsolete/hc_attrremovechild1.js
level1/core/obsolete/hc_attrremovechild2.js
level1/core/obsolete/hc_attrreplacechild1.js
level1/core/obsolete/hc_attrreplacechild2.js
level1/core/obsolete/hc_attrsetvalue1.js
level1/core/obsolete/hc_attrsetvalue2.js
level1/core/obsolete/hc_attrspecifiedvalue.js
level1/core/obsolete/hc_attrspecifiedvaluechanged.js
level1/core/obsolete/hc_documentcreateattribute.js
level1/core/obsolete/hc_documentinvalidcharacterexceptioncreateattribute.js
level1/core/obsolete/hc_documentinvalidcharacterexceptioncreateattribute1.js
level1/core/obsolete/hc_elementassociatedattribute.js
level1/core/obsolete/hc_elementcreatenewattribute.js
level1/core/obsolete/hc_elementgetattributenode.js
level1/core/obsolete/hc_elementgetattributenodenull.js
level1/core/obsolete/hc_elementgetelementempty.js
level1/core/obsolete/hc_elementinuseattributeerr.js
level1/core/obsolete/hc_elementnormalize2.js
level1/core/obsolete/hc_elementnotfounderr.js
level1/core/obsolete/hc_elementremoveattributeaftercreate.js
level1/core/obsolete/hc_elementremoveattributenode.js
level1/core/obsolete/hc_elementreplaceattributewithself.js
level1/core/obsolete/hc_elementreplaceexistingattribute.js
level1/core/obsolete/hc_elementreplaceexistingattributegevalue.js
level1/core/obsolete/hc_elementsetattributenodenull.js
level1/core/obsolete/hc_elementwrongdocumenterr.js
level1/core/obsolete/hc_namednodemapgetnameditem.js
level1/core/obsolete/hc_namednodemapinuseattributeerr.js
level1/core/obsolete/hc_namednodemapnotfounderr.js
level1/core/obsolete/hc_namednodemapremovenameditem.js
level1/core/obsolete/hc_namednodemapreturnattrnode.js
level1/core/obsolete/hc_namednodemapreturnfirstitem.js
level1/core/obsolete/hc_namednodemapreturnlastitem.js
level1/core/obsolete/hc_namednodemapreturnnull.js
level1/core/obsolete/hc_namednodemapsetnameditem.js
level1/core/obsolete/hc_namednodemapsetnameditemreturnvalue.js
level1/core/obsolete/hc_namednodemapsetnameditemthatexists.js
level1/core/obsolete/hc_namednodemapsetnameditemwithnewvalue.js
level1/core/obsolete/hc_namednodemapwrongdocumenterr.js
level1/core/obsolete/hc_nodeappendchildinvalidnodetype.js
level1/core/obsolete/hc_nodeattributenodename.js
level1/core/obsolete/hc_nodeattributenodetype.js
level1/core/obsolete/hc_nodeattributenodevalue.js
level1/core/obsolete/hc_nodeinsertbeforeinvalidnodetype.js
level1/core/obsolete/hc_nodereplacechildinvalidnodetype.js
level1/core/obsolete/hc_nodevalue03.js
level1/html/HTMLAnchorElement01.js
level1/html/HTMLAnchorElement04.js
level1/html/HTMLAnchorElement05.js
level1/html/HTMLAnchorElement07.js
level1/html/HTMLAnchorElement10.js
level1/html/HTMLAnchorElement11.js
level1/html/HTMLAnchorElement12.js
level1/html/HTMLAnchorElement13.js
level1/html/HTMLAnchorElement14.js
level1/html/HTMLAreaElement01.js
level1/html/HTMLAreaElement02.js
level1/html/HTMLAreaElement03.js
level1/html/HTMLAreaElement04.js
level1/html/HTMLAreaElement05.js
level1/html/HTMLAreaElement06.js
level1/html/HTMLAreaElement07.js
level1/html/HTMLAreaElement08.js
level1/html/HTMLButtonElement01.js
level1/html/HTMLButtonElement02.js
level1/html/HTMLButtonElement03.js
level1/html/HTMLButtonElement04.js
level1/html/HTMLButtonElement05.js
level1/html/HTMLButtonElement06.js
level1/html/HTMLButtonElement07.js
level1/html/HTMLButtonElement08.js
level1/html/HTMLDocument01.js
level1/html/HTMLDocument05.js
level1/html/HTMLDocument15.js
level1/html/HTMLDocument16.js
level1/html/HTMLDocument17.js
level1/html/HTMLDocument18.js
level1/html/HTMLDocument19.js
level1/html/HTMLDocument20.js
level1/html/HTMLDocument21.js
level1/html/HTMLElement01.js
level1/html/HTMLElement02.js
level1/html/HTMLElement03.js
level1/html/HTMLElement04.js
level1/html/HTMLElement05.js
level1/html/HTMLElement06.js
level1/html/HTMLElement07.js
level1/html/HTMLElement08.js
level1/html/HTMLElement09.js
level1/html/HTMLElement10.js
level1/html/HTMLElement100.js
level1/html/HTMLElement101.js
level1/html/HTMLElement102.js
level1/html/HTMLElement103.js
level1/html/HTMLElement104.js
level1/html/HTMLElement105.js
level1/html/HTMLElement106.js
level1/html/HTMLElement107.js
level1/html/HTMLElement108.js
level1/html/HTMLElement109.js
level1/html/HTMLElement11.js
level1/html/HTMLElement110.js
level1/html/HTMLElement111.js
level1/html/HTMLElement112.js
level1/html/HTMLElement113.js
level1/html/HTMLElement114.js
level1/html/HTMLElement115.js
level1/html/HTMLElement116.js
level1/html/HTMLElement117.js
level1/html/HTMLElement118.js
level1/html/HTMLElement119.js
level1/html/HTMLElement12.js
level1/html/HTMLElement120.js
level1/html/HTMLElement121.js
level1/html/HTMLElement122.js
level1/html/HTMLElement123.js
level1/html/HTMLElement124.js
level1/html/HTMLElement125.js
level1/html/HTMLElement126.js
level1/html/HTMLElement127.js
level1/html/HTMLElement128.js
level1/html/HTMLElement129.js
level1/html/HTMLElement13.js
level1/html/HTMLElement130.js
level1/html/HTMLElement131.js
level1/html/HTMLElement132.js
level1/html/HTMLElement133.js
level1/html/HTMLElement134.js
level1/html/HTMLElement135.js
level1/html/HTMLElement136.js
level1/html/HTMLElement137.js
level1/html/HTMLElement138.js
level1/html/HTMLElement139.js
level1/html/HTMLElement14.js
level1/html/HTMLElement140.js
level1/html/HTMLElement141.js
level1/html/HTMLElement142.js
level1/html/HTMLElement143.js
level1/html/HTMLElement144.js
level1/html/HTMLElement145.js
level1/html/HTMLElement15.js
level1/html/HTMLElement16.js
level1/html/HTMLElement17.js
level1/html/HTMLElement18.js
level1/html/HTMLElement19.js
level1/html/HTMLElement20.js
level1/html/HTMLElement21.js
level1/html/HTMLElement22.js
level1/html/HTMLElement23.js
level1/html/HTMLElement24.js
level1/html/HTMLElement25.js
level1/html/HTMLElement26.js
level1/html/HTMLElement27.js
level1/html/HTMLElement28.js
level1/html/HTMLElement29.js
level1/html/HTMLElement30.js
level1/html/HTMLElement31.js
level1/html/HTMLElement32.js
level1/html/HTMLElement33.js
level1/html/HTMLElement34.js
level1/html/HTMLElement35.js
level1/html/HTMLElement36.js
level1/html/HTMLElement37.js
level1/html/HTMLElement38.js
level1/html/HTMLElement39.js
level1/html/HTMLElement40.js
level1/html/HTMLElement41.js
level1/html/HTMLElement42.js
level1/html/HTMLElement43.js
level1/html/HTMLElement44.js
level1/html/HTMLElement45.js
level1/html/HTMLElement46.js
level1/html/HTMLElement47.js
level1/html/HTMLElement48.js
level1/html/HTMLElement49.js
level1/html/HTMLElement50.js
level1/html/HTMLElement51.js
level1/html/HTMLElement52.js
level1/html/HTMLElement53.js
level1/html/HTMLElement54.js
level1/html/HTMLElement55.js
level1/html/HTMLElement56.js
level1/html/HTMLElement57.js
level1/html/HTMLElement58.js
level1/html/HTMLElement59.js
level1/html/HTMLElement60.js
level1/html/HTMLElement61.js
level1/html/HTMLElement62.js
level1/html/HTMLElement63.js
level1/html/HTMLElement64.js
level1/html/HTMLElement65.js
level1/html/HTMLElement66.js
level1/html/HTMLElement67.js
level1/html/HTMLElement68.js
level1/html/HTMLElement69.js
level1/html/HTMLElement70.js
level1/html/HTMLElement71.js
level1/html/HTMLElement72.js
level1/html/HTMLElement73.js
level1/html/HTMLElement74.js
level1/html/HTMLElement75.js
level1/html/HTMLElement76.js
level1/html/HTMLElement77.js
level1/html/HTMLElement78.js
level1/html/HTMLElement79.js
level1/html/HTMLElement80.js
level1/html/HTMLElement81.js
level1/html/HTMLElement82.js
level1/html/HTMLElement83.js
level1/html/HTMLElement84.js
level1/html/HTMLElement85.js
level1/html/HTMLElement86.js
level1/html/HTMLElement87.js
level1/html/HTMLElement88.js
level1/html/HTMLElement89.js
level1/html/HTMLElement90.js
level1/html/HTMLElement91.js
level1/html/HTMLElement92.js
level1/html/HTMLElement93.js
level1/html/HTMLElement94.js
level1/html/HTMLElement95.js
level1/html/HTMLElement96.js
level1/html/HTMLElement97.js
level1/html/HTMLElement98.js
level1/html/HTMLElement99.js
level1/html/HTMLFieldSetElement01.js
level1/html/HTMLFieldSetElement02.js
level1/html/HTMLFormElement03.js
level1/html/HTMLFormElement04.js
level1/html/HTMLFormElement05.js
level1/html/HTMLFormElement06.js
level1/html/HTMLFormElement07.js
level1/html/HTMLFormElement08.js
level1/html/HTMLIFrameElement03.js
level1/html/HTMLIFrameElement07.js
level1/html/HTMLIFrameElement09.js
level1/html/HTMLIFrameElement10.js
level1/html/HTMLImageElement05.js
level1/html/HTMLImageElement06.js
level1/html/HTMLImageElement07.js
level1/html/HTMLImageElement09.js
level1/html/HTMLImageElement11.js
level1/html/HTMLImageElement12.js
level1/html/HTMLInputElement01.js
level1/html/HTMLInputElement02.js
level1/html/HTMLInputElement03.js
level1/html/HTMLInputElement04.js
level1/html/HTMLInputElement05.js
level1/html/HTMLInputElement07.js
level1/html/HTMLInputElement08.js
level1/html/HTMLInputElement09.js
level1/html/HTMLInputElement10.js
level1/html/HTMLInputElement11.js
level1/html/HTMLInputElement12.js
level1/html/HTMLInputElement13.js
level1/html/HTMLInputElement14.js
level1/html/HTMLInputElement15.js
level1/html/HTMLInputElement16.js
level1/html/HTMLInputElement18.js
level1/html/HTMLInputElement21.js
level1/html/HTMLLIElement02.js
level1/html/HTMLLabelElement01.js
level1/html/HTMLLabelElement02.js
level1/html/HTMLLabelElement03.js
level1/html/HTMLLabelElement04.js
level1/html/HTMLLinkElement01.js
level1/html/HTMLLinkElement03.js
level1/html/HTMLLinkElement04.js
level1/html/HTMLLinkElement05.js
level1/html/HTMLLinkElement06.js
level1/html/HTMLLinkElement08.js
level1/html/HTMLMapElement02.js
level1/html/HTMLMetaElement01.js
level1/html/HTMLMetaElement02.js
level1/html/HTMLMetaElement03.js
level1/html/HTMLMetaElement04.js
level1/html/HTMLModElement01.js
level1/html/HTMLModElement02.js
level1/html/HTMLModElement03.js
level1/html/HTMLModElement04.js
level1/html/HTMLOListElement02.js
level1/html/HTMLOListElement03.js
level1/html/HTMLObjectElement01.js
level1/html/HTMLObjectElement08.js
level1/html/HTMLObjectElement10.js
level1/html/HTMLObjectElement11.js
level1/html/HTMLObjectElement13.js
level1/html/HTMLObjectElement14.js
level1/html/HTMLObjectElement15.js
level1/html/HTMLObjectElement16.js
level1/html/HTMLObjectElement17.js
level1/html/HTMLObjectElement18.js
level1/html/HTMLObjectElement19.js
level1/html/HTMLOptGroupElement01.js
level1/html/HTMLOptGroupElement02.js
level1/html/HTMLOptionElement01.js
level1/html/HTMLOptionElement02.js
level1/html/HTMLOptionElement03.js
level1/html/HTMLOptionElement06.js
level1/html/HTMLOptionElement07.js
level1/html/HTMLOptionElement08.js
level1/html/HTMLParamElement02.js
level1/html/HTMLQuoteElement01.js
level1/html/HTMLQuoteElement02.js
level1/html/HTMLScriptElement01.js
level1/html/HTMLScriptElement02.js
level1/html/HTMLScriptElement03.js
level1/html/HTMLScriptElement04.js
level1/html/HTMLScriptElement05.js
level1/html/HTMLScriptElement06.js
level1/html/HTMLScriptElement07.js
level1/html/HTMLSelectElement03.js
level1/html/HTMLSelectElement06.js
level1/html/HTMLSelectElement07.js
level1/html/HTMLSelectElement08.js
level1/html/HTMLSelectElement09.js
level1/html/HTMLSelectElement10.js
level1/html/HTMLSelectElement11.js
level1/html/HTMLSelectElement12.js
level1/html/HTMLSelectElement13.js
level1/html/HTMLStyleElement01.js
level1/html/HTMLStyleElement02.js
level1/html/HTMLStyleElement03.js
level1/html/HTMLTableCellElement15.js
level1/html/HTMLTableCellElement16.js
level1/html/HTMLTableCellElement23.js
level1/html/HTMLTableCellElement24.js
level1/html/HTMLTableCellElement25.js
level1/html/HTMLTableColElement07.js
level1/html/HTMLTableColElement08.js
level1/html/HTMLTableElement02.js
level1/html/HTMLTableElement04.js
level1/html/HTMLTableElement06.js
level1/html/HTMLTableElement07.js
level1/html/HTMLTableElement12.js
level1/html/HTMLTableRowElement05.js
level1/html/HTMLTableSectionElement13.js
level1/html/HTMLTableSectionElement14.js
level1/html/HTMLTableSectionElement15.js
level1/html/HTMLTextAreaElement02.js
level1/html/HTMLTextAreaElement03.js
level1/html/HTMLTextAreaElement04.js
level1/html/HTMLTextAreaElement05.js
level1/html/HTMLTextAreaElement06.js
level1/html/HTMLTextAreaElement07.js
level1/html/HTMLTextAreaElement08.js
level1/html/HTMLTextAreaElement09.js
level1/html/HTMLTextAreaElement10.js
level1/html/HTMLTitleElement01.js
level1/html/anchor01.js
level1/html/anchor04.js
level1/html/anchor05.js
level1/html/area01.js
level1/html/area02.js
level1/html/area03.js
level1/html/area04.js
level1/html/button01.js
level1/html/button02.js
level1/html/button03.js
level1/html/button04.js
level1/html/button05.js
level1/html/button06.js
level1/html/button07.js
level1/html/button08.js
level1/html/button09.js
level1/html/doc01.js
level1/html/hasFeature01.js
level1/html/nyi/HTMLDocument02.js
level1/html/nyi/HTMLDocument03.js
level1/html/nyi/HTMLDocument04.js
level1/html/nyi/HTMLDocument07.js
level1/html/nyi/HTMLDocument09.js
level1/html/nyi/HTMLDocument10.js
level1/html/nyi/HTMLDocument12.js
level1/html/nyi/HTMLFormElement01.js
level1/html/nyi/HTMLFormElement09.js
level1/html/nyi/HTMLFormElement10.js
level1/html/nyi/HTMLInputElement19.js
level1/html/nyi/HTMLInputElement20.js
level1/html/nyi/HTMLInputElement22.js
level1/html/nyi/HTMLSelectElement01.js
level1/html/nyi/HTMLSelectElement02.js
level1/html/nyi/HTMLSelectElement04.js
level1/html/nyi/HTMLSelectElement05.js
level1/html/nyi/HTMLSelectElement14.js
level1/html/nyi/HTMLSelectElement15.js
level1/html/nyi/HTMLSelectElement16.js
level1/html/nyi/HTMLSelectElement17.js
level1/html/nyi/HTMLSelectElement18.js
level1/html/nyi/HTMLSelectElement19.js
level1/html/nyi/HTMLTableElement08.js
level1/html/nyi/HTMLTableElement09.js
level1/html/nyi/HTMLTableElement19.js
level1/html/nyi/HTMLTableElement20.js
level1/html/nyi/HTMLTableElement21.js
level1/html/nyi/HTMLTableElement22.js
level1/html/nyi/HTMLTableElement23.js
level1/html/nyi/HTMLTableElement24.js
level1/html/nyi/HTMLTableElement25.js
level1/html/nyi/HTMLTableElement26.js
level1/html/nyi/HTMLTableElement27.js
level1/html/nyi/HTMLTableElement28.js
level1/html/nyi/HTMLTableElement29.js
level1/html/nyi/HTMLTableElement30.js
level1/html/nyi/HTMLTableElement31.js
level1/html/nyi/HTMLTableElement32.js
level1/html/nyi/HTMLTableElement33.js
level1/html/nyi/HTMLTableRowElement01.js
level1/html/nyi/HTMLTextAreaElement13.js
level1/html/nyi/HTMLTextAreaElement14.js
level1/html/nyi/HTMLTextAreaElement15.js
level1/html/object01.js
level1/html/object06.js
level1/html/object07.js
level1/html/object08.js
level1/html/object10.js
level1/html/object11.js
level1/html/object12.js
level1/html/object13.js
level1/html/object14.js
level1/html/obsolete/HTMLAnchorElement02.js
level1/html/obsolete/HTMLAnchorElement03.js
level1/html/obsolete/HTMLAnchorElement06.js
level1/html/obsolete/HTMLAnchorElement08.js
level1/html/obsolete/HTMLAnchorElement09.js
level1/html/obsolete/HTMLAppletElement01.js
level1/html/obsolete/HTMLAppletElement02.js
level1/html/obsolete/HTMLAppletElement03.js
level1/html/obsolete/HTMLAppletElement04.js
level1/html/obsolete/HTMLAppletElement05.js
level1/html/obsolete/HTMLAppletElement06.js
level1/html/obsolete/HTMLAppletElement07.js
level1/html/obsolete/HTMLAppletElement08.js
level1/html/obsolete/HTMLAppletElement09.js
level1/html/obsolete/HTMLAppletElement10.js
level1/html/obsolete/HTMLAppletElement11.js
level1/html/obsolete/HTMLBRElement01.js
level1/html/obsolete/HTMLBaseFontElement01.js
level1/html/obsolete/HTMLBaseFontElement02.js
level1/html/obsolete/HTMLBaseFontElement03.js
level1/html/obsolete/HTMLBodyElement01.js
level1/html/obsolete/HTMLBodyElement02.js
level1/html/obsolete/HTMLBodyElement03.js
level1/html/obsolete/HTMLBodyElement04.js
level1/html/obsolete/HTMLBodyElement05.js
level1/html/obsolete/HTMLBodyElement06.js
level1/html/obsolete/HTMLCollection01.js
level1/html/obsolete/HTMLCollection02.js
level1/html/obsolete/HTMLCollection03.js
level1/html/obsolete/HTMLCollection04.js
level1/html/obsolete/HTMLCollection05.js
level1/html/obsolete/HTMLCollection06.js
level1/html/obsolete/HTMLCollection07.js
level1/html/obsolete/HTMLCollection08.js
level1/html/obsolete/HTMLCollection09.js
level1/html/obsolete/HTMLCollection10.js
level1/html/obsolete/HTMLCollection11.js
level1/html/obsolete/HTMLCollection12.js
level1/html/obsolete/HTMLDirectoryElement01.js
level1/html/obsolete/HTMLDivElement01.js
level1/html/obsolete/HTMLDlistElement01.js
level1/html/obsolete/HTMLDocument08.js
level1/html/obsolete/HTMLDocument11.js
level1/html/obsolete/HTMLDocument13.js
level1/html/obsolete/HTMLDocument14.js
level1/html/obsolete/HTMLFontElement01.js
level1/html/obsolete/HTMLFontElement02.js
level1/html/obsolete/HTMLFontElement03.js
level1/html/obsolete/HTMLFormElement02.js
level1/html/obsolete/HTMLFrameElement01.js
level1/html/obsolete/HTMLFrameElement02.js
level1/html/obsolete/HTMLFrameElement03.js
level1/html/obsolete/HTMLFrameElement04.js
level1/html/obsolete/HTMLFrameElement05.js
level1/html/obsolete/HTMLFrameElement06.js
level1/html/obsolete/HTMLFrameElement07.js
level1/html/obsolete/HTMLFrameElement08.js
level1/html/obsolete/HTMLFrameSetElement01.js
level1/html/obsolete/HTMLFrameSetElement02.js
level1/html/obsolete/HTMLHRElement01.js
level1/html/obsolete/HTMLHRElement02.js
level1/html/obsolete/HTMLHRElement03.js
level1/html/obsolete/HTMLHRElement04.js
level1/html/obsolete/HTMLHeadElement01.js
level1/html/obsolete/HTMLHeadingElement01.js
level1/html/obsolete/HTMLHeadingElement02.js
level1/html/obsolete/HTMLHeadingElement03.js
level1/html/obsolete/HTMLHeadingElement04.js
level1/html/obsolete/HTMLHeadingElement05.js
level1/html/obsolete/HTMLHeadingElement06.js
level1/html/obsolete/HTMLHtmlElement01.js
level1/html/obsolete/HTMLIFrameElement01.js
level1/html/obsolete/HTMLIFrameElement02.js
level1/html/obsolete/HTMLIFrameElement04.js
level1/html/obsolete/HTMLIFrameElement05.js
level1/html/obsolete/HTMLIFrameElement06.js
level1/html/obsolete/HTMLIFrameElement08.js
level1/html/obsolete/HTMLImageElement01.js
level1/html/obsolete/HTMLImageElement02.js
level1/html/obsolete/HTMLImageElement03.js
level1/html/obsolete/HTMLImageElement04.js
level1/html/obsolete/HTMLImageElement08.js
level1/html/obsolete/HTMLImageElement10.js
level1/html/obsolete/HTMLImageElement14.js
level1/html/obsolete/HTMLInputElement06.js
level1/html/obsolete/HTMLInputElement17.js
level1/html/obsolete/HTMLIsIndexElement01.js
level1/html/obsolete/HTMLIsIndexElement02.js
level1/html/obsolete/HTMLIsIndexElement03.js
level1/html/obsolete/HTMLLIElement01.js
level1/html/obsolete/HTMLLegendElement01.js
level1/html/obsolete/HTMLLegendElement02.js
level1/html/obsolete/HTMLLegendElement03.js
level1/html/obsolete/HTMLLegendElement04.js
level1/html/obsolete/HTMLLinkElement02.js
level1/html/obsolete/HTMLLinkElement07.js
level1/html/obsolete/HTMLLinkElement09.js
level1/html/obsolete/HTMLMapElement01.js
level1/html/obsolete/HTMLMenuElement01.js
level1/html/obsolete/HTMLOListElement01.js
level1/html/obsolete/HTMLObjectElement02.js
level1/html/obsolete/HTMLObjectElement03.js
level1/html/obsolete/HTMLObjectElement04.js
level1/html/obsolete/HTMLObjectElement05.js
level1/html/obsolete/HTMLObjectElement06.js
level1/html/obsolete/HTMLObjectElement07.js
level1/html/obsolete/HTMLObjectElement09.js
level1/html/obsolete/HTMLObjectElement12.js
level1/html/obsolete/HTMLOptionElement04.js
level1/html/obsolete/HTMLOptionElement05.js
level1/html/obsolete/HTMLOptionElement09.js
level1/html/obsolete/HTMLParagraphElement01.js
level1/html/obsolete/HTMLParamElement01.js
level1/html/obsolete/HTMLParamElement03.js
level1/html/obsolete/HTMLParamElement04.js
level1/html/obsolete/HTMLPreElement01.js
level1/html/obsolete/HTMLTableCaptionElement01.js
level1/html/obsolete/HTMLTableCellElement01.js
level1/html/obsolete/HTMLTableCellElement02.js
level1/html/obsolete/HTMLTableCellElement03.js
level1/html/obsolete/HTMLTableCellElement04.js
level1/html/obsolete/HTMLTableCellElement05.js
level1/html/obsolete/HTMLTableCellElement06.js
level1/html/obsolete/HTMLTableCellElement07.js
level1/html/obsolete/HTMLTableCellElement08.js
level1/html/obsolete/HTMLTableCellElement09.js
level1/html/obsolete/HTMLTableCellElement10.js
level1/html/obsolete/HTMLTableCellElement11.js
level1/html/obsolete/HTMLTableCellElement12.js
level1/html/obsolete/HTMLTableCellElement13.js
level1/html/obsolete/HTMLTableCellElement14.js
level1/html/obsolete/HTMLTableCellElement17.js
level1/html/obsolete/HTMLTableCellElement18.js
level1/html/obsolete/HTMLTableCellElement19.js
level1/html/obsolete/HTMLTableCellElement20.js
level1/html/obsolete/HTMLTableCellElement21.js
level1/html/obsolete/HTMLTableCellElement22.js
level1/html/obsolete/HTMLTableCellElement26.js
level1/html/obsolete/HTMLTableCellElement27.js
level1/html/obsolete/HTMLTableCellElement28.js
level1/html/obsolete/HTMLTableCellElement29.js
level1/html/obsolete/HTMLTableCellElement30.js
level1/html/obsolete/HTMLTableColElement01.js
level1/html/obsolete/HTMLTableColElement02.js
level1/html/obsolete/HTMLTableColElement03.js
level1/html/obsolete/HTMLTableColElement04.js
level1/html/obsolete/HTMLTableColElement05.js
level1/html/obsolete/HTMLTableColElement06.js
level1/html/obsolete/HTMLTableColElement09.js
level1/html/obsolete/HTMLTableColElement10.js
level1/html/obsolete/HTMLTableColElement11.js
level1/html/obsolete/HTMLTableColElement12.js
level1/html/obsolete/HTMLTableElement01.js
level1/html/obsolete/HTMLTableElement03.js
level1/html/obsolete/HTMLTableElement05.js
level1/html/obsolete/HTMLTableElement10.js
level1/html/obsolete/HTMLTableElement11.js
level1/html/obsolete/HTMLTableElement13.js
level1/html/obsolete/HTMLTableElement14.js
level1/html/obsolete/HTMLTableElement15.js
level1/html/obsolete/HTMLTableElement16.js
level1/html/obsolete/HTMLTableElement17.js
level1/html/obsolete/HTMLTableElement18.js
level1/html/obsolete/HTMLTableRowElement02.js
level1/html/obsolete/HTMLTableRowElement03.js
level1/html/obsolete/HTMLTableRowElement04.js
level1/html/obsolete/HTMLTableRowElement06.js
level1/html/obsolete/HTMLTableRowElement07.js
level1/html/obsolete/HTMLTableRowElement08.js
level1/html/obsolete/HTMLTableRowElement09.js
level1/html/obsolete/HTMLTableRowElement10.js
level1/html/obsolete/HTMLTableRowElement11.js
level1/html/obsolete/HTMLTableRowElement12.js
level1/html/obsolete/HTMLTableRowElement13.js
level1/html/obsolete/HTMLTableRowElement14.js
level1/html/obsolete/HTMLTableSectionElement01.js
level1/html/obsolete/HTMLTableSectionElement02.js
level1/html/obsolete/HTMLTableSectionElement03.js
level1/html/obsolete/HTMLTableSectionElement04.js
level1/html/obsolete/HTMLTableSectionElement05.js
level1/html/obsolete/HTMLTableSectionElement06.js
level1/html/obsolete/HTMLTableSectionElement07.js
level1/html/obsolete/HTMLTableSectionElement08.js
level1/html/obsolete/HTMLTableSectionElement09.js
level1/html/obsolete/HTMLTableSectionElement10.js
level1/html/obsolete/HTMLTableSectionElement11.js
level1/html/obsolete/HTMLTableSectionElement12.js
level1/html/obsolete/HTMLTableSectionElement16.js
level1/html/obsolete/HTMLTableSectionElement17.js
level1/html/obsolete/HTMLTableSectionElement18.js
level1/html/obsolete/HTMLTableSectionElement19.js
level1/html/obsolete/HTMLTableSectionElement20.js
level1/html/obsolete/HTMLTableSectionElement21.js
level1/html/obsolete/HTMLTableSectionElement22.js
level1/html/obsolete/HTMLTableSectionElement23.js
level1/html/obsolete/HTMLTableSectionElement24.js
level1/html/obsolete/HTMLTextAreaElement01.js
level1/html/obsolete/HTMLTextAreaElement11.js
level1/html/obsolete/HTMLTextAreaElement12.js
level1/html/obsolete/HTMLUListElement01.js
level1/html/obsolete/HTMLUListElement02.js
level1/html/obsolete/anchor02.js
level1/html/obsolete/anchor03.js
level1/html/obsolete/anchor06.js
level1/html/obsolete/basefont01.js
level1/html/obsolete/body01.js
level1/html/obsolete/dlist01.js
level1/html/obsolete/object02.js
level1/html/obsolete/object03.js
level1/html/obsolete/object04.js
level1/html/obsolete/object05.js
level1/html/obsolete/object09.js
level1/html/obsolete/object15.js
level1/html/obsolete/table02.js
level1/html/obsolete/table03.js
level1/html/obsolete/table04.js
level1/html/obsolete/table06.js
level1/html/obsolete/table07.js
level1/html/obsolete/table08.js
level1/html/obsolete/table09.js
level1/html/obsolete/table10.js
level1/html/obsolete/table12.js
level1/html/obsolete/table15.js
level1/html/obsolete/table17.js
level1/html/obsolete/table18.js
level1/html/obsolete/table19.js
level1/html/obsolete/table20.js
level1/html/obsolete/table21.js
level1/html/obsolete/table22.js
level1/html/obsolete/table23.js
level1/html/obsolete/table24.js
level1/html/obsolete/table26.js
level1/html/obsolete/table27.js
level1/html/obsolete/table29.js
level1/html/obsolete/table30.js
level1/html/obsolete/table31.js
level1/html/obsolete/table32.js
level1/html/obsolete/table33.js
level1/html/obsolete/table35.js
level1/html/obsolete/table36.js
level1/html/obsolete/table37.js
level1/html/obsolete/table38.js
level1/html/obsolete/table39.js
level1/html/obsolete/table40.js
level1/html/obsolete/table41.js
level1/html/obsolete/table42.js
level1/html/obsolete/table43.js
level1/html/obsolete/table44.js
level1/html/obsolete/table45.js
level1/html/obsolete/table46.js
level1/html/obsolete/table47.js
level1/html/obsolete/table48.js
level1/html/obsolete/table49.js
level1/html/obsolete/table50.js
level1/html/obsolete/table52.js
level1/html/obsolete/table53.js
level1/html/table01.js
level1/html/table25.js
level1/html/table28.js
level1/html/table34.js
level1/html/table51.js
~~~

</details>

<details>
<summary>R17b — 74 individual filenames, relative to vendor/kernel/node_modules/@mixmark-io/domino/test/w3c/</summary>

~~~text
README.md
harness/DomTestCase.js
harness/index.js
index.js
level1/core/files/.cvsignore
level1/core/files/hc_nodtdstaff.html
level1/core/files/hc_staff.html
level1/core/files/staff.dtd
level1/html/files/.cvsignore
level1/html/files/HTMLDocument04.html
level1/html/files/anchor.html
level1/html/files/anchor2.html
level1/html/files/applet.html
level1/html/files/applet2.html
level1/html/files/area.html
level1/html/files/area2.html
level1/html/files/base.html
level1/html/files/base2.html
level1/html/files/basefont.html
level1/html/files/body.html
level1/html/files/br.html
level1/html/files/button.html
level1/html/files/collection.html
level1/html/files/directory.html
level1/html/files/div.html
level1/html/files/dl.html
level1/html/files/document.html
level1/html/files/element.html
level1/html/files/fieldset.html
level1/html/files/font.html
level1/html/files/form.html
level1/html/files/form2.html
level1/html/files/form3.html
level1/html/files/frame.html
level1/html/files/frameset.html
level1/html/files/head.html
level1/html/files/heading.html
level1/html/files/hr.html
level1/html/files/html.html
level1/html/files/iframe.html
level1/html/files/img.html
level1/html/files/input.html
level1/html/files/isindex.html
level1/html/files/label.html
level1/html/files/legend.html
level1/html/files/li.html
level1/html/files/link.html
level1/html/files/link2.html
level1/html/files/map.html
level1/html/files/menu.html
level1/html/files/meta.html
level1/html/files/mod.html
level1/html/files/object.html
level1/html/files/object2.html
level1/html/files/olist.html
level1/html/files/optgroup.html
level1/html/files/option.html
level1/html/files/paragraph.html
level1/html/files/param.html
level1/html/files/pre.html
level1/html/files/quote.html
level1/html/files/script.html
level1/html/files/select.html
level1/html/files/style.html
level1/html/files/table.html
level1/html/files/table1.html
level1/html/files/tablecaption.html
level1/html/files/tablecell.html
level1/html/files/tablecol.html
level1/html/files/tablerow.html
level1/html/files/tablesection.html
level1/html/files/textarea.html
level1/html/files/title.html
level1/html/files/ulist.html
~~~

</details>

### 3. 代码借鉴与参考 / Code and design references

| ID | Files / 涉及文件 | Upstream / 来源项目 | Use / 复用方式 | License / 许可 | Attribution / 署名 |
| --- | --- | --- | --- | --- | --- |
| C01 | `plugins/connector-wechat/media.mjs` | PyPI `weixin-ilink` 0.3.5，zongrongjin | 注释确认仅参考协议事实，独立用 Node.js 重写，不分发 SDK / Protocol facts only, independently implemented; SDK not shipped. | 原 SDK 为 MIT / MIT for the SDK. | 协议参考已在 [NOTICE](NOTICE.md#wechat-media-protocol-attribution) 署名。 / Reference credited in NOTICE. |
| C02 | `plugins/connector-wechat/protocol.mjs` | 注释指向历史 `deep/src/wechat/wx.py` / Historical file named in the code. | 注释说沿用实测报文形状、未复用其进程模型；原文件与提交未在本次发布树定位，是否复制或改写代码需人工确认。 / Fields are attributed; whether code was copied or adapted is unverified. | 需人工确认 / Unverified. | 需人工确认原项目权属、许可及署名。 / Verify ownership, license and attribution. |
| C03 | `src/backend.mjs` 的 `finish_task` | DeepSeek Harness `dsh-tools` 的 `end_turn` 模式 / DSH `end_turn` pattern. | 注释写「照抄 end_turn 的写法」；需人工确认是仅复用退出标记与机制，还是复制或改写了具体代码。 / Usage is documented; actual code reuse unverified. | 现有随包 `@deepseek-ai/dsh-tools@0.2.0-rc.2` 声明 MIT；被参考原文件的修订及许可需人工确认。 / Bundled version: MIT; verify the exact source revision. | 需人工确认；如复制或改写，保留相应声明。 / Retain notices if copied/adapted. |
| C04 | `src/dsh-loader.mjs`、`src/runtime.mjs`、`src/mcp.mjs`、`src/mcp-slim.mjs` | DeepSeek Harness `@deepseek-ai/dsh-mcp-client`、Model Context Protocol / MCP SDK | 已核实是随包依赖及 SDK 接入；本项目配置与工具裁减未找到其他代码移植声明，其他 MCP 客户端是否被参考需人工确认。 / SDK integration verified; other structural or code references unverified. | 随包 DSH 客户端 `0.2.0-rc.2` 声明 MIT；此候选未单列 `@modelcontextprotocol/sdk`，不推定它随包。其他来源需人工确认。 / Bundled DSH client: MIT; a standalone MCP SDK is not listed. | 保留随包模块声明，其他参考、复制或改写的署名需人工确认。 / Check any additional attribution. |
| C05 | `src/i18n.mjs`、`src/copy/*.mjs`、`plugins/*/copy.mjs` | 就近词库；本地重构报告未点名外部项目 / Module-local catalogs; no named upstream. | 本地报告记录词库拆分与加载器重构，组织相似不足以判断是否照抄；实际参考/复用范围需人工确认。 / The recorded refactor does not establish external reuse. | 需人工确认（如有外部来源） / Unverified if external. | 需人工确认是否有来源及署名义务。 / Verify any upstream and required attribution. |
| C06 | `src/channel-kit.mjs`；企微/QQ 方案与 `connector-wecom` 不在本发行包 / WeCom/QQ work is out of package. | 企微调研：`WecomTeam/wecom-aibot-python-sdk`、`sunnoy/openclaw-plugin-wecom`、`GouGouGit/OpenClaw-Wechat`、`UNLINEARITY/CLI-WeChat-Bridge`；QQ 调研：`botuniverse/onebot`、NapCatQQ、Lagrange。 | 现存企微报告标注参考架构、不复制 AGPL 实现，插件接口对齐本项目微信；未见企微/QQ 实现随包。调研是否影响随包公共骨架，以及是否复制或改写，需人工确认。 / Research-only in evidence; verify any carry-over into the shipped skeleton. | 企微报告分别记录 MIT、ISC、MIT、AGPL-3.0-or-later；不是当前包许可。QQ 版本与许可如有复用需人工确认。 / Research metadata, not package terms. | 调研不等于随包；仅在确认有复用后判定对应署名。 / Verify obligations if code was reused. |
| C07 | `plugins/ui-web/index.mjs`、`plugins/ui-web/copy.mjs` | 本机说明页及内嵌文案；未识别到外部模板 / Inline help page, no external template identified. | 模块内嵌 HTML，无独立模板资源；未找到复制声明。 / Inline HTML; no copying evidence found. | 未确认有外部来源 / No external origin established. | 未发现新增外部署名；若有未标明的模板参考需人工确认。 / Verify any undocumented source. |

Service endpoints (WeChat iLink, DeepSeek, Bing, DuckDuckGo), interoperability terminology and in-project examples are not counted as copied source. Package-vendored code is in class 1; external assets and examples inside packages are tracked in class 2. / 服务端点、互操作术语、同项目内示例不作复制证据。随包依赖代码见第 1 类，其附带外部资源、用例另见第 2 类。

### 4. 明确不随包 / Not included

| ID | Item / 项目 | Distribution / 分发说明 |
| --- | --- | --- |
| X01 | `vendor/desktop-touch-mcp`（历史记录约 178 MB，不是本版体积） | 用户需要时自行安装；内置 `/mcp` 可接入。见 [NOTICE](NOTICE.md#historical-components-not-distributed-here)。 / Install separately if needed. |
| X02 | 功能运行时所需外部可执行程序/字体（含 ffmpeg、浏览器、系统 PowerShell 或用户字体） | 不随包，按功能从 PATH、系统位置、用户目录或配置取用；不指上表明确随包的 npm 原生组件。见 [README 发布说明](README.md#known-behavior-and-design-decisions)。 / Externally provided when needed. |
| X03 | 原始开发 `node_modules` 树 | 只发裁剪后的可达依赖子集；候选仍含第 2 类登记的依赖附属资源。 / Only a trimmed dependency closure, not the original tree. |
| X04 | `assets/icon/favicon-32.png`、`assets/icon/icon-512.png`、`assets/icon/icon.ico`、`assets/icon/preview.png` | 不在候选包清单中。四个源树图标的上游与许可证未确认；若拟加入，按「来源不明，发布前需替换或删除」处理，除非能证明来源和权利。 / Not shipped; verify provenance or replace/remove if ever added. |
| X05 | 企业微信/QQ 调研与实现；Hermes Agent 的 Anthropic PowerPoint 技能 | 不随包；不等同于随包的个人微信。 / Not shipped; separate from personal WeChat. |
| X06 | 用户数据、凭据与本项目测试产物 | 不分发。见 [README 数据目录](README.md#data-directory)。 / Not shipped. |

---

<a id="generated-dependency-inventory"></a>

## 自动生成的依赖清单 / Generated dependency inventory

<!-- Generated by tools/generate-third-party-licenses.mjs. Do not edit by hand. -->

Scope: vendored release tree of `a2p2a-agents@0.1.0` (built on win32/x64, Node v24.14.0), 181 third-party package instances. Repeated packages at distinct paths are listed separately.

License expressions and repositories come from installed package.json files. A blank repository means the package did not declare one. License and notice documents are copied from installed packages, with identical text deduplicated after CRLF normalization. Missing files are flagged; their text is not inferred from the SPDX identifier.

**DeepSeek Harness:** **55 distinct `@deepseek-ai/dsh-*` package names** (55 DSH instances; no meta package); each row is marked **DSH** and shows the license as actually declared.

## GPL / AGPL / LGPL review

No GPL or AGPL expression was declared by the scanned packages. This does not rule out obligations from separately bundled components.

**LGPL components present. Review their distribution and notice obligations separately from GPL/AGPL.**

- `@img/sharp-wasm32@0.35.5`: `Apache-2.0 AND LGPL-3.0-or-later AND MIT` (`vendor/kernel/node_modules/@img/sharp-wasm32`)
- `@img/sharp-win32-x64@0.35.5`: `Apache-2.0 AND LGPL-3.0-or-later` (`vendor/kernel/node_modules/@img/sharp-win32-x64`)

## Counts by declared license

| License | Installed instances |
| --- | ---: |
| `0BSD` | 1 |
| `Apache-2.0` | 36 |
| `Apache-2.0 AND LGPL-3.0-or-later` | 1 |
| `Apache-2.0 AND LGPL-3.0-or-later AND MIT` | 1 |
| `BSD-2-Clause` | 1 |
| `BSD-3-Clause` | 12 |
| `ISC` | 3 |
| `MIT` | 124 |
| `Python-2.0` | 1 |
| `Unlicense` | 1 |

## Inventory findings: 9 row(s) with missing license text or metadata

- `@aws-sdk/credential-provider-http@3.972.74` (`vendor/kernel/node_modules/@aws-sdk/credential-provider-http`): No recognized license/copyright file in the package root or license directory.
- `@aws-sdk/credential-provider-login@3.972.79` (`vendor/kernel/node_modules/@aws-sdk/credential-provider-login`): No recognized license/copyright file in the package root or license directory.
- `@aws-sdk/nested-clients@3.997.46` (`vendor/kernel/node_modules/@aws-sdk/nested-clients`): No recognized license/copyright file in the package root or license directory.
- `@earendil-works/pi-ai@0.87.1` (`vendor/kernel/node_modules/@earendil-works/pi-ai`): No recognized license/copyright file in the package root or license directory.
- `@earendil-works/pi-telemetry@0.87.1` (`vendor/kernel/node_modules/@earendil-works/pi-telemetry`): No recognized license/copyright file in the package root or license directory.
- `@koromix/koffi-win32-x64@3.1.1` (`vendor/kernel/node_modules/@koromix/koffi-win32-x64`): No recognized license/copyright file in the package root or license directory.
- `data-uri-to-buffer@4.0.1` (`vendor/kernel/node_modules/data-uri-to-buffer`): No recognized license/copyright file in the package root or license directory.
- `proxy-agent-negotiate@1.1.0` (`vendor/kernel/node_modules/proxy-agent-negotiate`): No recognized license/copyright file in the package root or license directory.
- `standardwebhooks@1.1.1` (`vendor/kernel/node_modules/standardwebhooks`): No recognized license/copyright file in the package root or license directory.

## MIT (124)

| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |
| --- | --- | --- | --- | --- | --- |
| `@anthropic-ai/sdk` | `0.124.0` | `MIT` | `github:anthropics/anthropic-sdk-typescript` | Transitive: `vendor/kernel/node_modules/@anthropic-ai/sdk` | [LICENSE](#text-1) |
| `@babel/runtime` | `7.29.7` | `MIT` | `https://github.com/babel/babel.git` | Transitive: `vendor/kernel/node_modules/@babel/runtime` | [LICENSE](#text-9) |
| `@deepseek-ai/cordis` | `4.0.4` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/cordis` | [LICENSE](#text-10) |
| `@deepseek-ai/cordis-plugin-include` | `1.0.9` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/cordis-plugin-include` | [LICENSE](#text-10) |
| `@deepseek-ai/cordis-plugin-loader` | `1.0.5` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/cordis-plugin-loader` | [LICENSE](#text-10) |
| `@deepseek-ai/cordis-plugin-timer` | `1.1.6` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/cordis-plugin-timer` | [LICENSE](#text-10) |
| `@deepseek-ai/cosmokit` | `1.8.5` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/cosmokit` | [LICENSE](#text-10) |
| `@deepseek-ai/dsh-agent` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-agent` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-agent-loop` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-agent-loop` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-attachment` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-attachment` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-attachment-local` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-attachment-local` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-authorization` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-authorization` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-brand` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-brand` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-command-compact` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-command-compact` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-commands` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-commands` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-compaction` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-compaction` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-compaction-basic` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-compaction-basic` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-compaction-image-offload` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-compaction-image-offload` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-compaction-tool-result-pruner` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-compaction-tool-result-pruner` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-credentials` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-credentials` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-fs` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-fs` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-home-paths` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-home-paths` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-http-proxy` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-http-proxy` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-invariants` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-invariants` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-jobs` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-jobs` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-jobs-local` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-jobs-local` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-launch-environment` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-launch-environment` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-lazy-require` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-lazy-require` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-llm` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-llm` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-llm-pi-ai` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-llm-pi-ai` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-llm-retry` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-llm-retry` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-mcp-client` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-mcp-client` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-mcp-resources` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-mcp-resources` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-ptc-runtime` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-ptc-runtime` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-sandbox` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-sandbox` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-sandbox-policy` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-sandbox-policy` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-scope` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-scope` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format-catalog` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format-catalog` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format-v0-to-v1` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format-v0-to-v1` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format-v1-to-v2` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format-v1-to-v2` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format-v2-to-v3` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format-v2-to-v3` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-format-v3-to-v4` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-format-v3-to-v4` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-persistence` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-persistence` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-persistence-jsonl` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-persistence-jsonl` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-session-projection` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-session-projection` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-storage` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-storage` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-storage-domain` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-storage-domain` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-subprocess` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-subprocess` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-system-prompt` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-system-prompt` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-timeout` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-timeout` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-token-meter` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-token-meter` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-tool-web` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-tool-web` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-tools` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-tools` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-typert-protocol` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-typert-protocol` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-user-approval` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-user-approval` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-util-crypto` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-util-crypto` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-util-values` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-util-values` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-web` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-web` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-web-fetch-http` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-web-fetch-http` | [LICENSE](#text-11) |
| `@deepseek-ai/dsh-workspace` **DSH** | `0.2.0-rc.2` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/dsh-workspace` | [LICENSE](#text-11) |
| `@deepseek-ai/schemastery` | `3.18.4` | `MIT` | `git+https://github.com/deepseek-ai/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/schemastery` | [LICENSE](#text-10) |
| `@earendil-works/pi-ai` | `0.87.1` | `MIT` | `git+https://github.com/earendil-works/pi.git` | Transitive: `vendor/kernel/node_modules/@earendil-works/pi-ai` | **Missing license text** |
| `@earendil-works/pi-telemetry` | `0.87.1` | `MIT` | `git+https://github.com/earendil-works/pi.git` | Transitive: `vendor/kernel/node_modules/@earendil-works/pi-telemetry` | **Missing license text** |
| `@emnapi/runtime` | `1.11.3` | `MIT` | `git+https://github.com/toyobayashi/emnapi.git` | Transitive: `vendor/kernel/node_modules/@emnapi/runtime` | [LICENSE](#text-12) |
| `@img/colour` | `1.1.0` | `MIT` | `git+https://github.com/lovell/colour.git` | Transitive: `vendor/kernel/node_modules/@img/colour` | [LICENSE.md](#text-14) |
| `@joplin/turndown-plugin-gfm` | `1.0.68` | `MIT` | `https://github.com/laurent22/joplin-turndown-plugin-gfm.git` | Transitive: `vendor/kernel/node_modules/@joplin/turndown-plugin-gfm` | [LICENSE](#text-16) |
| `@koromix/koffi-win32-x64` | `3.1.1` | `MIT` | `https://github.com/Koromix/koffi` | Transitive: `vendor/kernel/node_modules/@koromix/koffi-win32-x64` | **Missing license text** |
| `@modelcontextprotocol/client` | `2.0.0` | `MIT` | `git+https://github.com/modelcontextprotocol/typescript-sdk.git` | Transitive: `vendor/kernel/node_modules/@modelcontextprotocol/client` | [LICENSE](#text-18) |
| `@modelcontextprotocol/core` | `2.0.0` | `MIT` | `git+https://github.com/modelcontextprotocol/typescript-sdk.git` | Transitive: `vendor/kernel/node_modules/@modelcontextprotocol/core` | [LICENSE](#text-18) |
| `@stablelib/base64` | `1.0.1` | `MIT` | `https://github.com/StableLib/stablelib` | Transitive: `vendor/kernel/node_modules/@stablelib/base64` | [LICENSE](#text-20) |
| `@standard-schema/spec` | `1.1.0` | `MIT` | `https://github.com/standard-schema/standard-schema` | Transitive: `vendor/kernel/node_modules/@standard-schema/spec` | [LICENSE](#text-21) |
| `agent-base` | `7.1.4` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/gaxios/node_modules/agent-base` | [LICENSE](#text-22) |
| `agent-base` | `9.0.0` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/agent-base` | [LICENSE](#text-22) |
| `base64-js` | `1.5.1` | `MIT` | `git://github.com/beatgammit/base64-js.git` | Transitive: `vendor/kernel/node_modules/base64-js` | [LICENSE](#text-24) |
| `bignumber.js` | `9.3.1` | `MIT` | `https://github.com/MikeMcl/bignumber.js.git` | Transitive: `vendor/kernel/node_modules/bignumber.js` | [LICENCE.md](#text-25) |
| `bowser` | `2.14.1` | `MIT` | `git+https://github.com/bowser-js/bowser.git` | Transitive: `vendor/kernel/node_modules/bowser` | [LICENSE](#text-26) |
| `cross-spawn` | `7.0.6` | `MIT` | `git@github.com:moxystudio/node-cross-spawn.git` | Transitive: `vendor/kernel/node_modules/cross-spawn` | [LICENSE](#text-28) |
| `data-uri-to-buffer` | `4.0.1` | `MIT` | `git://github.com/TooTallNate/node-data-uri-to-buffer.git` | Transitive: `vendor/kernel/node_modules/data-uri-to-buffer` | **Missing license text** |
| `debug` | `4.4.3` | `MIT` | `git://github.com/debug-js/debug.git` | Transitive: `vendor/kernel/node_modules/gaxios/node_modules/debug` | [LICENSE](#text-37) |
| `debug` | `4.4.3` | `MIT` | `git://github.com/debug-js/debug.git` | Transitive: `vendor/kernel/node_modules/http-proxy-agent/node_modules/debug` | [LICENSE](#text-37) |
| `debug` | `4.4.3` | `MIT` | `git://github.com/debug-js/debug.git` | Transitive: `vendor/kernel/node_modules/https-proxy-agent/node_modules/debug` | [LICENSE](#text-37) |
| `eventsource` | `3.0.7` | `MIT` | `git://git@github.com/EventSource/eventsource.git` | Transitive: `vendor/kernel/node_modules/eventsource` | [LICENSE](#text-31) |
| `eventsource-parser` | `3.1.1` | `MIT` | `git+ssh://git@github.com/rexxars/eventsource-parser.git` | Transitive: `vendor/kernel/node_modules/eventsource-parser` | [LICENSE](#text-32) |
| `extend` | `3.0.2` | `MIT` | `https://github.com/justmoon/node-extend.git` | Transitive: `vendor/kernel/node_modules/extend` | [LICENSE](#text-33) |
| `fetch-blob` | `3.2.0` | `MIT` | `https://github.com/node-fetch/fetch-blob.git` | Transitive: `vendor/kernel/node_modules/fetch-blob` | [LICENSE](#text-35) |
| `formdata-polyfill` | `4.0.10` | `MIT` | `git+https://jimmywarting@github.com/jimmywarting/FormData.git` | Transitive: `vendor/kernel/node_modules/formdata-polyfill` | [LICENSE](#text-36) |
| `http-proxy-agent` | `9.1.0` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/http-proxy-agent` | [LICENSE](#text-39) |
| `https-proxy-agent` | `7.0.6` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/gaxios/node_modules/https-proxy-agent` | [LICENSE](#text-22) |
| `https-proxy-agent` | `9.1.0` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/https-proxy-agent` | [LICENSE](#text-22) |
| `ipaddr.js` | `2.5.0` | `MIT` | `git+https://github.com/whitequark/ipaddr.js.git` | Transitive: `vendor/kernel/node_modules/ipaddr.js` | [LICENSE](#text-40) |
| `jose` | `6.2.12` | `MIT` | `panva/jose` | Transitive: `vendor/kernel/node_modules/jose` | [LICENSE.md](#text-42) |
| `js-yaml` | `4.3.2` | `MIT` | `nodeca/js-yaml` | Transitive: `vendor/kernel/node_modules/js-yaml` | [LICENSE](#text-43) |
| `json-bigint` | `1.0.0` | `MIT` | `git@github.com:sidorares/json-bigint.git` | Transitive: `vendor/kernel/node_modules/json-bigint` | [LICENSE](#text-44) |
| `json-schema-to-ts` | `3.1.1` | `MIT` | `git+https://github.com/ThomasAribart/json-schema-to-ts.git` | Transitive: `vendor/kernel/node_modules/json-schema-to-ts` | [LICENSE](#text-45) |
| `jwa` | `2.0.1` | `MIT` | `git://github.com/brianloveswords/node-jwa.git` | Transitive: `vendor/kernel/node_modules/jwa` | [LICENSE](#text-46) |
| `jws` | `4.0.1` | `MIT` | `git://github.com/brianloveswords/node-jws.git` | Transitive: `vendor/kernel/node_modules/jws` | [LICENSE](#text-46) |
| `koffi` | `3.1.1` | `MIT` | `https://github.com/Koromix/koffi` | Transitive: `vendor/kernel/node_modules/koffi` | [LICENSE.txt](#text-47) |
| `ms` | `2.1.3` | `MIT` | `vercel/ms` | Transitive: `vendor/kernel/node_modules/gaxios/node_modules/ms` | [license.md](#text-38) |
| `ms` | `2.1.3` | `MIT` | `vercel/ms` | Transitive: `vendor/kernel/node_modules/http-proxy-agent/node_modules/ms` | [license.md](#text-38) |
| `ms` | `2.1.3` | `MIT` | `vercel/ms` | Transitive: `vendor/kernel/node_modules/https-proxy-agent/node_modules/ms` | [license.md](#text-38) |
| `node-addon-native-custom-loader` | `0.1.7` | `MIT` | `git+https://github.com/deepseek-ai/dsh-node-addon-require-builtin.git` | Transitive: `vendor/kernel/node_modules/node-addon-native-custom-loader` | [LICENSE](#text-48) |
| `node-addon-require-builtin` | `0.1.7` | `MIT` | `git+https://github.com/deepseek-ai/dsh-node-addon-require-builtin.git` | Transitive: `vendor/kernel/node_modules/node-addon-require-builtin` | [LICENSE](#text-48) |
| `node-addon-require-builtin-win32-x64-msvc` | `0.1.7` | `MIT` | `git+https://github.com/deepseek-ai/dsh-node-addon-require-builtin.git` | Transitive: `vendor/kernel/node_modules/node-addon-require-builtin-win32-x64-msvc` | [LICENSE](#text-48) |
| `node-domexception` | `1.0.0` | `MIT` | `git+https://github.com/jimmywarting/node-domexception.git` | Transitive: `vendor/kernel/node_modules/node-domexception` | [LICENSE](#text-49) |
| `node-fetch` | `3.3.2` | `MIT` | `https://github.com/node-fetch/node-fetch.git` | Transitive: `vendor/kernel/node_modules/node-fetch` | [LICENSE.md](#text-50) |
| `p-retry` | `4.6.2` | `MIT` | `sindresorhus/p-retry` | Transitive: `vendor/kernel/node_modules/p-retry` | [license](#text-52) |
| `partial-json` | `0.1.7` | `MIT` | `https://github.com/promplate/partial-json-parser-js` | Transitive: `vendor/kernel/node_modules/partial-json` | [LICENSE](#text-53) |
| `path-key` | `3.1.1` | `MIT` | `sindresorhus/path-key` | Transitive: `vendor/kernel/node_modules/path-key` | [license](#text-52) |
| `pkce-challenge` | `5.0.1` | `MIT` | `git+https://github.com/crouchcd/pkce-challenge.git` | Transitive: `vendor/kernel/node_modules/pkce-challenge` | [LICENSE](#text-54) |
| `proxy-agent-negotiate` | `1.1.0` | `MIT` | `https://github.com/TooTallNate/proxy-agents.git` | Transitive: `vendor/kernel/node_modules/proxy-agent-negotiate` | **Missing license text** |
| `retry` | `0.13.1` | `MIT` | `git://github.com/tim-kos/node-retry.git` | Transitive: `vendor/kernel/node_modules/retry` | [License](#text-56) |
| `safe-buffer` | `5.2.1` | `MIT` | `git://github.com/feross/safe-buffer.git` | Transitive: `vendor/kernel/node_modules/safe-buffer` | [LICENSE](#text-57) |
| `shebang-command` | `2.0.0` | `MIT` | `kevva/shebang-command` | Transitive: `vendor/kernel/node_modules/shebang-command` | [license](#text-58) |
| `shebang-regex` | `3.0.0` | `MIT` | `sindresorhus/shebang-regex` | Transitive: `vendor/kernel/node_modules/shebang-regex` | [license](#text-52) |
| `standardwebhooks` | `1.1.1` | `MIT` | `https://github.com/standard-webhooks/standard-webhooks` | Transitive: `vendor/kernel/node_modules/standardwebhooks` | **Missing license text** |
| `ts-algebra` | `2.0.0` | `MIT` | `git+https://github.com/ThomasAribart/ts-algebra.git` | Transitive: `vendor/kernel/node_modules/ts-algebra` | [LICENSE](#text-45) |
| `turndown` | `7.2.4` | `MIT` | `https://github.com/mixmark-io/turndown.git` | Transitive: `vendor/kernel/node_modules/turndown` | [LICENSE](#text-16) |
| `typebox` | `1.3.27` | `MIT` | `https://github.com/sinclairzx81/typebox` | Transitive: `vendor/kernel/node_modules/typebox` | [license](#text-60) |
| `undici` | `8.11.2` | `MIT` | `git+https://github.com/nodejs/undici.git` | Transitive: `vendor/kernel/node_modules/undici` | [LICENSE](#text-61) |
| `web-streams-polyfill` | `3.3.3` | `MIT` | `git+https://github.com/MattiasBuelens/web-streams-polyfill.git` | Transitive: `vendor/kernel/node_modules/web-streams-polyfill` | [LICENSE](#text-62) |
| `ws` | `8.22.0` | `MIT` | `git+https://github.com/websockets/ws.git` | Transitive: `vendor/kernel/node_modules/ws` | [LICENSE](#text-63) |
| `zod` | `4.6.5` | `MIT` | `git+https://github.com/colinhacks/zod.git` | Transitive: `vendor/kernel/node_modules/zod` | [LICENSE](#text-64) |

## Apache-2.0 (36)

| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |
| --- | --- | --- | --- | --- | --- |
| `@aws-sdk/client-bedrock-runtime` | `3.1127.0` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/client-bedrock-runtime` | [LICENSE](#text-3) |
| `@aws-sdk/core` | `3.978.1` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/core` | [LICENSE](#text-4) |
| `@aws-sdk/credential-provider-env` | `3.972.72` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-env` | [LICENSE](#text-5) |
| `@aws-sdk/credential-provider-http` | `3.972.74` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-http` | **Missing license text** |
| `@aws-sdk/credential-provider-ini` | `3.973.17` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-ini` | [LICENSE](#text-5) |
| `@aws-sdk/credential-provider-login` | `3.972.79` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-login` | **Missing license text** |
| `@aws-sdk/credential-provider-node` | `3.972.84` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-node` | [LICENSE](#text-5) |
| `@aws-sdk/credential-provider-process` | `3.972.72` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-process` | [LICENSE](#text-6) |
| `@aws-sdk/credential-provider-sso` | `3.973.16` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-sso` | [LICENSE](#text-6) |
| `@aws-sdk/credential-provider-web-identity` | `3.972.78` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-web-identity` | [LICENSE](#text-6) |
| `@aws-sdk/eventstream-handler-node` | `3.972.35` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/eventstream-handler-node` | [LICENSE](#text-7) |
| `@aws-sdk/middleware-eventstream` | `3.972.30` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/middleware-eventstream` | [LICENSE](#text-8) |
| `@aws-sdk/middleware-websocket` | `3.972.54` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/middleware-websocket` | [LICENSE](#text-7) |
| `@aws-sdk/nested-clients` | `3.997.46` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/nested-clients` | **Missing license text** |
| `@aws-sdk/signature-v4-multi-region` | `3.996.47` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/signature-v4-multi-region` | [LICENSE](#text-7) |
| `@aws-sdk/token-providers` | `3.1127.0` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/token-providers` | [LICENSE](#text-5) |
| `@aws-sdk/token-providers` | `3.1138.0` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/credential-provider-sso/node_modules/@aws-sdk/token-providers` | [LICENSE](#text-5) |
| `@aws-sdk/types` | `3.974.6` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/types` | [LICENSE](#text-5) |
| `@aws-sdk/xml-builder` | `3.972.41` | `Apache-2.0` | `https://github.com/aws/aws-sdk-js-v3.git` | Transitive: `vendor/kernel/node_modules/@aws-sdk/xml-builder` | [LICENSE](#text-5) |
| `@aws/lambda-invoke-store` | `0.3.0` | `Apache-2.0` | `git+https://github.com/awslabs/aws-lambda-invoke-store.git` | Transitive: `vendor/kernel/node_modules/@aws/lambda-invoke-store` | [LICENSE](#text-2) |
| `@google/genai` | `2.21.0` | `Apache-2.0` | `https://github.com/googleapis/js-genai.git` | Transitive: `vendor/kernel/node_modules/@google/genai` | [LICENSE](#text-13) |
| `@smithy/core` | `3.35.0` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/core` | [LICENSE](#text-7) |
| `@smithy/credential-provider-imds` | `4.5.2` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/credential-provider-imds` | [LICENSE](#text-5) |
| `@smithy/fetch-http-handler` | `5.8.0` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/fetch-http-handler` | [LICENSE](#text-5) |
| `@smithy/node-http-handler` | `4.12.1` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/node-http-handler` | [LICENSE](#text-5) |
| `@smithy/signature-v4` | `5.7.4` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/signature-v4` | [LICENSE](#text-5) |
| `@smithy/types` | `4.19.0` | `Apache-2.0` | `https://github.com/smithy-lang/smithy-typescript.git` | Transitive: `vendor/kernel/node_modules/@smithy/types` | [LICENSE](#text-7) |
| `detect-libc` | `2.1.2` | `Apache-2.0` | `git://github.com/lovell/detect-libc.git` | Transitive: `vendor/kernel/node_modules/detect-libc` | [LICENSE](#text-29) |
| `ecdsa-sig-formatter` | `1.0.11` | `Apache-2.0` | `git+ssh://git@github.com/Brightspace/node-ecdsa-sig-formatter.git` | Transitive: `vendor/kernel/node_modules/ecdsa-sig-formatter` | [LICENSE](#text-30) |
| `gaxios` | `7.3.1` | `Apache-2.0` | `https://github.com/googleapis/google-cloud-node.git` | Transitive: `vendor/kernel/node_modules/gaxios` | [LICENSE](#text-13) |
| `gcp-metadata` | `8.1.2` | `Apache-2.0` | `https://github.com/googleapis/google-cloud-node-core.git` | Transitive: `vendor/kernel/node_modules/gcp-metadata` | [LICENSE](#text-13) |
| `google-auth-library` | `10.9.1` | `Apache-2.0` | `https://github.com/googleapis/google-cloud-node.git` | Transitive: `vendor/kernel/node_modules/google-auth-library` | [LICENSE](#text-13) |
| `google-logging-utils` | `1.1.3` | `Apache-2.0` | `https://github.com/googleapis/google-cloud-node-core.git` | Transitive: `vendor/kernel/node_modules/google-logging-utils` | [LICENSE](#text-13) |
| `long` | `5.3.2` | `Apache-2.0` | `https://github.com/dcodeIO/long.js.git` | Transitive: `vendor/kernel/node_modules/long` | [LICENSE](#text-13) |
| `openai` | `6.40.0` | `Apache-2.0` | `github:openai/openai-node` | Transitive: `vendor/kernel/node_modules/openai` | [LICENSE](#text-51) |
| `sharp` | `0.35.5` | `Apache-2.0` | `git+https://github.com/lovell/sharp.git` | Transitive: `vendor/kernel/node_modules/sharp` | [LICENSE](#text-15) |

## BSD (14)

| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |
| --- | --- | --- | --- | --- | --- |
| `@deepseek-ai/node-addon-system` | `0.1.2` | `BSD-3-Clause` | `git+https://github.com/deepseek-harness/deepseek-harness.git` | Transitive: `vendor/kernel/node_modules/@deepseek-ai/node-addon-system` | [LICENSE](#text-11) |
| `@mixmark-io/domino` | `2.2.0` | `BSD-2-Clause` | `https://github.com/mixmark-io/domino.git` | Transitive: `vendor/kernel/node_modules/@mixmark-io/domino` | [LICENSE](#text-17) |
| `@protobufjs/aspromise` | `1.1.2` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/aspromise` | [LICENSE](#text-19) |
| `@protobufjs/base64` | `1.1.2` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/base64` | [LICENSE](#text-19) |
| `@protobufjs/codegen` | `2.0.5` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/codegen` | [LICENSE](#text-19) |
| `@protobufjs/eventemitter` | `1.1.1` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/eventemitter` | [LICENSE](#text-19) |
| `@protobufjs/fetch` | `1.1.1` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/fetch` | [LICENSE](#text-19) |
| `@protobufjs/float` | `1.0.2` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/float` | [LICENSE](#text-19) |
| `@protobufjs/path` | `1.1.2` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/path` | [LICENSE](#text-19) |
| `@protobufjs/pool` | `1.1.0` | `BSD-3-Clause` | `https://github.com/dcodeIO/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/pool` | [LICENSE](#text-19) |
| `@protobufjs/utf8` | `1.1.2` | `BSD-3-Clause` | `https://github.com/protobufjs/protobuf.js.git` | Transitive: `vendor/kernel/node_modules/@protobufjs/utf8` | [LICENSE](#text-19) |
| `buffer-equal-constant-time` | `1.0.1` | `BSD-3-Clause` | `git@github.com:goinstant/buffer-equal-constant-time.git` | Transitive: `vendor/kernel/node_modules/buffer-equal-constant-time` | [LICENSE.txt](#text-27) |
| `protobufjs` | `7.6.6` | `BSD-3-Clause` | `protobufjs/protobuf.js` | Transitive: `vendor/kernel/node_modules/protobufjs` | [LICENSE](#text-55) |
| `tslib` | `2.8.1` | `0BSD` | `https://github.com/Microsoft/tslib.git` | Transitive: `vendor/kernel/node_modules/tslib` | [LICENSE.txt](#text-59) |

## ISC (3)

| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |
| --- | --- | --- | --- | --- | --- |
| `isexe` | `2.0.0` | `ISC` | `git+https://github.com/isaacs/isexe.git` | Transitive: `vendor/kernel/node_modules/isexe` | [LICENSE](#text-41) |
| `semver` | `7.8.5` | `ISC` | `git+https://github.com/npm/node-semver.git` | Transitive: `vendor/kernel/node_modules/semver` | [LICENSE](#text-41) |
| `which` | `2.0.2` | `ISC` | `git://github.com/isaacs/node-which.git` | Transitive: `vendor/kernel/node_modules/which` | [LICENSE](#text-41) |

## Other (4)

| Package | Version | Declared license | Repository | Relation and installation path | License and notice texts |
| --- | --- | --- | --- | --- | --- |
| `@img/sharp-wasm32` | `0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later AND MIT` | `git+https://github.com/lovell/sharp.git` | Transitive: `vendor/kernel/node_modules/@img/sharp-wasm32` | [LICENSE](#text-15) |
| `@img/sharp-win32-x64` | `0.35.5` | `Apache-2.0 AND LGPL-3.0-or-later` | `git+https://github.com/lovell/sharp.git` | Transitive: `vendor/kernel/node_modules/@img/sharp-win32-x64` | [LICENSE](#text-15) |
| `argparse` | `2.0.1` | `Python-2.0` | `nodeca/argparse` | Transitive: `vendor/kernel/node_modules/argparse` | [LICENSE](#text-23) |
| `fast-sha256` | `1.3.0` | `Unlicense` | `https://github.com/dchest/fast-sha256-js` | Transitive: `vendor/kernel/node_modules/fast-sha256` | [LICENSE](#text-34) |

## Original license and notice texts

See the links in each row for the original text(s) that apply. Shared text is reproduced once.

### MIT texts

<a id="text-1"></a>

#### text-1

First source: `vendor/kernel/node_modules/@anthropic-ai/sdk/LICENSE`.

~~~
Copyright 2023 Anthropic, PBC.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


~~~

<a id="text-9"></a>

#### text-9

First source: `vendor/kernel/node_modules/@babel/runtime/LICENSE`.

~~~
MIT License

Copyright (c) 2014-present Sebastian McKenzie and other contributors

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-10"></a>

#### text-10

First source: `vendor/kernel/node_modules/@deepseek-ai/cordis/LICENSE` (6 copies; see inventory links).

~~~
MIT License

Copyright (c) 2021-present Shigma

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-11"></a>

#### text-11

First source: `vendor/kernel/node_modules/@deepseek-ai/dsh-agent/LICENSE` (56 copies; see inventory links).

~~~
MIT License

Copyright (c) 2026 DeepSeek

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-12"></a>

#### text-12

First source: `vendor/kernel/node_modules/@emnapi/runtime/LICENSE`.

~~~
MIT License

Copyright (c) 2021-present Toyobayashi

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-14"></a>

#### text-14

First source: `vendor/kernel/node_modules/@img/colour/LICENSE.md`.

~~~
# Licensing

## color

Copyright (c) 2012 Heather Arthur

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## color-convert

Copyright (c) 2011-2016 Heather Arthur <fayearthur@gmail.com>.
Copyright (c) 2016-2021 Josh Junon <josh@junon.me>.

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## color-string

Copyright (c) 2011 Heather Arthur <fayearthur@gmail.com>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## color-name

The MIT License (MIT)
Copyright (c) 2015 Dmitry Ivanov

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-16"></a>

#### text-16

First source: `vendor/kernel/node_modules/@joplin/turndown-plugin-gfm/LICENSE` (2 copies; see inventory links).

~~~
MIT License

Copyright (c) 2017 Dom Christie

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-18"></a>

#### text-18

First source: `vendor/kernel/node_modules/@modelcontextprotocol/client/LICENSE` (2 copies; see inventory links).

~~~
The MCP project is undergoing a licensing transition from the MIT License to the Apache License, Version 2.0 ("Apache-2.0"). All new code and specification contributions to the project are licensed under Apache-2.0. Documentation contributions (excluding specifications) are licensed under CC-BY-4.0.

Contributions for which relicensing consent has been obtained are licensed under Apache-2.0. Contributions made by authors who originally licensed their work under the MIT License and who have not yet granted explicit permission to relicense remain licensed under the MIT License.

No rights beyond those granted by the applicable original license are conveyed for such contributions.

---

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to the Licensor for inclusion in the Work by the copyright
      owner or by an individual or Legal Entity authorized to submit on behalf
      of the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

---

MIT License

Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

Creative Commons Attribution 4.0 International (CC-BY-4.0)

Documentation in this project (excluding specifications) is licensed under
CC-BY-4.0. See https://creativecommons.org/licenses/by/4.0/legalcode for
the full license text.

~~~

<a id="text-20"></a>

#### text-20

First source: `vendor/kernel/node_modules/@stablelib/base64/LICENSE`.

~~~
This software is licensed under the MIT license:

Copyright (C) 2016 Dmitry Chestnykh

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies
of the Software, and to permit persons to whom the Software is furnished to do
so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-21"></a>

#### text-21

First source: `vendor/kernel/node_modules/@standard-schema/spec/LICENSE`.

~~~
MIT License

Copyright (c) 2024 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
~~~

<a id="text-22"></a>

#### text-22

First source: `vendor/kernel/node_modules/agent-base/LICENSE` (4 copies; see inventory links).

~~~
(The MIT License)

Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
~~~

<a id="text-24"></a>

#### text-24

First source: `vendor/kernel/node_modules/base64-js/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) 2014 Jameson Little

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

~~~

<a id="text-25"></a>

#### text-25

First source: `vendor/kernel/node_modules/bignumber.js/LICENCE.md`.

~~~
The MIT License (MIT)
=====================

Copyright © `<2025>` `Michael Mclaughlin`

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the “Software”), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.


~~~

<a id="text-26"></a>

#### text-26

First source: `vendor/kernel/node_modules/bowser/LICENSE`.

~~~
Copyright 2015, Dustin Diaz (the "Original Author")
All rights reserved.

MIT License

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

Distributions of all or part of the Software intended to be used
by the recipients as they would use the unmodified Software,
containing modifications that substantially alter, remove, or
disable functionality of the Software, outside of the documented
configuration mechanisms provided by the Software, shall be
modified such that the Original Author's bug reporting email
addresses and urls are either replaced with the contact information
of the parties responsible for the changes, or removed entirely.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.


Except where noted, this license applies to any and all software
programs and associated documentation files created by the
Original Author, when distributed with the Software.

~~~

<a id="text-28"></a>

#### text-28

First source: `vendor/kernel/node_modules/cross-spawn/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) 2018 Made With MOXY Lda <hello@moxy.studio>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

~~~

<a id="text-31"></a>

#### text-31

First source: `vendor/kernel/node_modules/eventsource/LICENSE`.

~~~
The MIT License

Copyright (c) EventSource GitHub organisation

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-32"></a>

#### text-32

First source: `vendor/kernel/node_modules/eventsource-parser/LICENSE`.

~~~
MIT License

Copyright (c) 2026 Espen Hovlandsdal <espen@hovlandsdal.com>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-33"></a>

#### text-33

First source: `vendor/kernel/node_modules/extend/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) 2014 Stefan Thomas

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


~~~

<a id="text-35"></a>

#### text-35

First source: `vendor/kernel/node_modules/fetch-blob/LICENSE`.

~~~
MIT License

Copyright (c) 2019 David Frank

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-36"></a>

#### text-36

First source: `vendor/kernel/node_modules/formdata-polyfill/LICENSE`.

~~~
MIT License

Copyright (c) 2016 Jimmy Karl Roland Wärting

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-37"></a>

#### text-37

First source: `vendor/kernel/node_modules/gaxios/node_modules/debug/LICENSE` (3 copies; see inventory links).

~~~
(The MIT License)

Copyright (c) 2014-2017 TJ Holowaychuk <tj@vision-media.ca>
Copyright (c) 2018-2021 Josh Junon

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the 'Software'), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.


~~~

<a id="text-38"></a>

#### text-38

First source: `vendor/kernel/node_modules/gaxios/node_modules/ms/license.md` (3 copies; see inventory links).

~~~
The MIT License (MIT)

Copyright (c) 2020 Vercel, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-39"></a>

#### text-39

First source: `vendor/kernel/node_modules/http-proxy-agent/LICENSE`.

~~~
(The MIT License)

Copyright (c) 2013 Nathan Rajlich <nathan@tootallnate.net>

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
'Software'), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-40"></a>

#### text-40

First source: `vendor/kernel/node_modules/ipaddr.js/LICENSE`.

~~~
Copyright (C) 2011-2017 whitequark <whitequark@whitequark.org>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

~~~

<a id="text-42"></a>

#### text-42

First source: `vendor/kernel/node_modules/jose/LICENSE.md`.

~~~
The MIT License (MIT)

Copyright (c) 2018 Filip Skokan

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-43"></a>

#### text-43

First source: `vendor/kernel/node_modules/js-yaml/LICENSE`.

~~~
(The MIT License)

Copyright (C) 2011-2015 by Vitaly Puzrin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

~~~

<a id="text-44"></a>

#### text-44

First source: `vendor/kernel/node_modules/json-bigint/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) 2013 Andrey Sidorov

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-45"></a>

#### text-45

First source: `vendor/kernel/node_modules/json-schema-to-ts/LICENSE` (2 copies; see inventory links).

~~~
MIT License

Copyright (c) 2020 Thomas Aribart

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-46"></a>

#### text-46

First source: `vendor/kernel/node_modules/jwa/LICENSE` (2 copies; see inventory links).

~~~
Copyright (c) 2013 Brian J. Brennan

Permission is hereby granted, free of charge, to any person obtaining a copy 
of this software and associated documentation files (the "Software"), to deal in 
the Software without restriction, including without limitation the rights to use, 
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the 
Software, and to permit persons to whom the Software is furnished to do so, 
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all 
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, 
INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR 
PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-47"></a>

#### text-47

First source: `vendor/kernel/node_modules/koffi/LICENSE.txt`.

~~~
MIT License

Copyright (C) 2026  Niels Martignène <niels.martignene@protonmail.com>

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the “Software”), to deal in
the Software without restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-48"></a>

#### text-48

First source: `vendor/kernel/node_modules/node-addon-native-custom-loader/LICENSE` (3 copies; see inventory links).

~~~
MIT License

Copyright (c) 2026 node-addon-require-builtin contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-49"></a>

#### text-49

First source: `vendor/kernel/node_modules/node-domexception/LICENSE`.

~~~
MIT License

Copyright (c) 2021 Jimmy Wärting

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-50"></a>

#### text-50

First source: `vendor/kernel/node_modules/node-fetch/LICENSE.md`.

~~~
The MIT License (MIT)

Copyright (c) 2016 - 2020 Node Fetch Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.


~~~

<a id="text-52"></a>

#### text-52

First source: `vendor/kernel/node_modules/p-retry/license` (3 copies; see inventory links).

~~~
MIT License

Copyright (c) Sindre Sorhus <sindresorhus@gmail.com> (sindresorhus.com)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-53"></a>

#### text-53

First source: `vendor/kernel/node_modules/partial-json/LICENSE`.

~~~
MIT License

Copyright (c) 2023 Promplate Dev Team

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-54"></a>

#### text-54

First source: `vendor/kernel/node_modules/pkce-challenge/LICENSE`.

~~~
MIT License

Copyright (c) 2019 

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-56"></a>

#### text-56

First source: `vendor/kernel/node_modules/retry/License`.

~~~
Copyright (c) 2011:
Tim Koschützki (tim@debuggable.com)
Felix Geisendörfer (felix@debuggable.com)

 Permission is hereby granted, free of charge, to any person obtaining a copy
 of this software and associated documentation files (the "Software"), to deal
 in the Software without restriction, including without limitation the rights
 to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 copies of the Software, and to permit persons to whom the Software is
 furnished to do so, subject to the following conditions:

 The above copyright notice and this permission notice shall be included in
 all copies or substantial portions of the Software.

 THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 THE SOFTWARE.

~~~

<a id="text-57"></a>

#### text-57

First source: `vendor/kernel/node_modules/safe-buffer/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) Feross Aboukhadijeh

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

~~~

<a id="text-58"></a>

#### text-58

First source: `vendor/kernel/node_modules/shebang-command/license`.

~~~
MIT License

Copyright (c) Kevin Mårtensson <kevinmartensson@gmail.com> (github.com/kevva)

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-60"></a>

#### text-60

First source: `vendor/kernel/node_modules/typebox/license`.

~~~
TypeBox

The MIT License (MIT)

Copyright (c) 2017-2026 Haydn Paterson

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
~~~

<a id="text-61"></a>

#### text-61

First source: `vendor/kernel/node_modules/undici/LICENSE`.

~~~
MIT License

Copyright (c) Matteo Collina and Undici contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-62"></a>

#### text-62

First source: `vendor/kernel/node_modules/web-streams-polyfill/LICENSE`.

~~~
The MIT License (MIT)

Copyright (c) 2024 Mattias Buelens
Copyright (c) 2016 Diwank Singh Tomer

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~

<a id="text-63"></a>

#### text-63

First source: `vendor/kernel/node_modules/ws/LICENSE`.

~~~
Copyright (c) 2011 Einar Otto Stangvik <einaros@gmail.com>
Copyright (c) 2013 Arnout Kazemier and contributors
Copyright (c) 2016 Luigi Pinca and contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS
FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

~~~

<a id="text-64"></a>

#### text-64

First source: `vendor/kernel/node_modules/zod/LICENSE`.

~~~
MIT License

Copyright (c) 2025 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

~~~


### Apache-2.0 texts

<a id="text-2"></a>

#### text-2

First source: `vendor/kernel/node_modules/@aws/lambda-invoke-store/LICENSE`.

~~~

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

~~~

<a id="text-3"></a>

#### text-3

First source: `vendor/kernel/node_modules/@aws-sdk/client-bedrock-runtime/LICENSE`.

~~~
                                Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2018-2023 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-4"></a>

#### text-4

First source: `vendor/kernel/node_modules/@aws-sdk/core/LICENSE`.

~~~
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2018 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
~~~

<a id="text-5"></a>

#### text-5

First source: `vendor/kernel/node_modules/@aws-sdk/credential-provider-env/LICENSE` (11 copies; see inventory links).

~~~
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2018-2020 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
~~~

<a id="text-6"></a>

#### text-6

First source: `vendor/kernel/node_modules/@aws-sdk/credential-provider-process/LICENSE` (3 copies; see inventory links).

~~~
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2019 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
~~~

<a id="text-7"></a>

#### text-7

First source: `vendor/kernel/node_modules/@aws-sdk/eventstream-handler-node/LICENSE` (5 copies; see inventory links).

~~~
                                Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2019 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-8"></a>

#### text-8

First source: `vendor/kernel/node_modules/@aws-sdk/middleware-eventstream/LICENSE`.

~~~
                                Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2018-2020 Amazon.com, Inc. or its affiliates. All Rights Reserved.

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-13"></a>

#### text-13

First source: `vendor/kernel/node_modules/@google/genai/LICENSE` (6 copies; see inventory links).

~~~

                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-15"></a>

#### text-15

First source: `vendor/kernel/node_modules/@img/sharp-wasm32/LICENSE` (3 copies; see inventory links).

~~~
Apache License
Version 2.0, January 2004
http://www.apache.org/licenses/

TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

1. Definitions.

"License" shall mean the terms and conditions for use, reproduction, and
distribution as defined by Sections 1 through 9 of this document.

"Licensor" shall mean the copyright owner or entity authorized by the copyright
owner that is granting the License.

"Legal Entity" shall mean the union of the acting entity and all other entities
that control, are controlled by, or are under common control with that entity.
For the purposes of this definition, "control" means (i) the power, direct or
indirect, to cause the direction or management of such entity, whether by
contract or otherwise, or (ii) ownership of fifty percent (50%) or more of the
outstanding shares, or (iii) beneficial ownership of such entity.

"You" (or "Your") shall mean an individual or Legal Entity exercising
permissions granted by this License.

"Source" form shall mean the preferred form for making modifications, including
but not limited to software source code, documentation source, and configuration
files.

"Object" form shall mean any form resulting from mechanical transformation or
translation of a Source form, including but not limited to compiled object code,
generated documentation, and conversions to other media types.

"Work" shall mean the work of authorship, whether in Source or Object form, made
available under the License, as indicated by a copyright notice that is included
in or attached to the work (an example is provided in the Appendix below).

"Derivative Works" shall mean any work, whether in Source or Object form, that
is based on (or derived from) the Work and for which the editorial revisions,
annotations, elaborations, or other modifications represent, as a whole, an
original work of authorship. For the purposes of this License, Derivative Works
shall not include works that remain separable from, or merely link (or bind by
name) to the interfaces of, the Work and Derivative Works thereof.

"Contribution" shall mean any work of authorship, including the original version
of the Work and any modifications or additions to that Work or Derivative Works
thereof, that is intentionally submitted to Licensor for inclusion in the Work
by the copyright owner or by an individual or Legal Entity authorized to submit
on behalf of the copyright owner. For the purposes of this definition,
"submitted" means any form of electronic, verbal, or written communication sent
to the Licensor or its representatives, including but not limited to
communication on electronic mailing lists, source code control systems, and
issue tracking systems that are managed by, or on behalf of, the Licensor for
the purpose of discussing and improving the Work, but excluding communication
that is conspicuously marked or otherwise designated in writing by the copyright
owner as "Not a Contribution."

"Contributor" shall mean Licensor and any individual or Legal Entity on behalf
of whom a Contribution has been received by Licensor and subsequently
incorporated within the Work.

2. Grant of Copyright License.

Subject to the terms and conditions of this License, each Contributor hereby
grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free,
irrevocable copyright license to reproduce, prepare Derivative Works of,
publicly display, publicly perform, sublicense, and distribute the Work and such
Derivative Works in Source or Object form.

3. Grant of Patent License.

Subject to the terms and conditions of this License, each Contributor hereby
grants to You a perpetual, worldwide, non-exclusive, no-charge, royalty-free,
irrevocable (except as stated in this section) patent license to make, have
made, use, offer to sell, sell, import, and otherwise transfer the Work, where
such license applies only to those patent claims licensable by such Contributor
that are necessarily infringed by their Contribution(s) alone or by combination
of their Contribution(s) with the Work to which such Contribution(s) was
submitted. If You institute patent litigation against any entity (including a
cross-claim or counterclaim in a lawsuit) alleging that the Work or a
Contribution incorporated within the Work constitutes direct or contributory
patent infringement, then any patent licenses granted to You under this License
for that Work shall terminate as of the date such litigation is filed.

4. Redistribution.

You may reproduce and distribute copies of the Work or Derivative Works thereof
in any medium, with or without modifications, and in Source or Object form,
provided that You meet the following conditions:

You must give any other recipients of the Work or Derivative Works a copy of
this License; and
You must cause any modified files to carry prominent notices stating that You
changed the files; and
You must retain, in the Source form of any Derivative Works that You distribute,
all copyright, patent, trademark, and attribution notices from the Source form
of the Work, excluding those notices that do not pertain to any part of the
Derivative Works; and
If the Work includes a "NOTICE" text file as part of its distribution, then any
Derivative Works that You distribute must include a readable copy of the
attribution notices contained within such NOTICE file, excluding those notices
that do not pertain to any part of the Derivative Works, in at least one of the
following places: within a NOTICE text file distributed as part of the
Derivative Works; within the Source form or documentation, if provided along
with the Derivative Works; or, within a display generated by the Derivative
Works, if and wherever such third-party notices normally appear. The contents of
the NOTICE file are for informational purposes only and do not modify the
License. You may add Your own attribution notices within Derivative Works that
You distribute, alongside or as an addendum to the NOTICE text from the Work,
provided that such additional attribution notices cannot be construed as
modifying the License.
You may add Your own copyright statement to Your modifications and may provide
additional or different license terms and conditions for use, reproduction, or
distribution of Your modifications, or for any such Derivative Works as a whole,
provided Your use, reproduction, and distribution of the Work otherwise complies
with the conditions stated in this License.

5. Submission of Contributions.

Unless You explicitly state otherwise, any Contribution intentionally submitted
for inclusion in the Work by You to the Licensor shall be under the terms and
conditions of this License, without any additional terms or conditions.
Notwithstanding the above, nothing herein shall supersede or modify the terms of
any separate license agreement you may have executed with Licensor regarding
such Contributions.

6. Trademarks.

This License does not grant permission to use the trade names, trademarks,
service marks, or product names of the Licensor, except as required for
reasonable and customary use in describing the origin of the Work and
reproducing the content of the NOTICE file.

7. Disclaimer of Warranty.

Unless required by applicable law or agreed to in writing, Licensor provides the
Work (and each Contributor provides its Contributions) on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied,
including, without limitation, any warranties or conditions of TITLE,
NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A PARTICULAR PURPOSE. You are
solely responsible for determining the appropriateness of using or
redistributing the Work and assume any risks associated with Your exercise of
permissions under this License.

8. Limitation of Liability.

In no event and under no legal theory, whether in tort (including negligence),
contract, or otherwise, unless required by applicable law (such as deliberate
and grossly negligent acts) or agreed to in writing, shall any Contributor be
liable to You for damages, including any direct, indirect, special, incidental,
or consequential damages of any character arising as a result of this License or
out of the use or inability to use the Work (including but not limited to
damages for loss of goodwill, work stoppage, computer failure or malfunction, or
any and all other commercial damages or losses), even if such Contributor has
been advised of the possibility of such damages.

9. Accepting Warranty or Additional Liability.

While redistributing the Work or Derivative Works thereof, You may choose to
offer, and charge a fee for, acceptance of support, warranty, indemnity, or
other liability obligations and/or rights consistent with this License. However,
in accepting such obligations, You may act only on Your own behalf and on Your
sole responsibility, not on behalf of any other Contributor, and only if You
agree to indemnify, defend, and hold each Contributor harmless for any liability
incurred by, or claims asserted against, such Contributor by reason of your
accepting any such warranty or additional liability.

END OF TERMS AND CONDITIONS

APPENDIX: How to apply the Apache License to your work

To apply the Apache License to your work, attach the following boilerplate
notice, with the fields enclosed by brackets "[]" replaced with your own
identifying information. (Don't include the brackets!) The text should be
enclosed in the appropriate comment syntax for the file format. We also
recommend that a file or class name and description of purpose be included on
the same "printed page" as the copyright notice for easier identification within
third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

     http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-29"></a>

#### text-29

First source: `vendor/kernel/node_modules/detect-libc/LICENSE`.

~~~
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright {yyyy} {name of copyright owner}

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-30"></a>

#### text-30

First source: `vendor/kernel/node_modules/ecdsa-sig-formatter/LICENSE`.

~~~
Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "{}"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2015 D2L Corporation

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~

<a id="text-51"></a>

#### text-51

First source: `vendor/kernel/node_modules/openai/LICENSE`.

~~~
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright 2026 OpenAI

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.

~~~


### BSD texts

- Shared text: [text-11](#text-11)
<a id="text-17"></a>

#### text-17

First source: `vendor/kernel/node_modules/@mixmark-io/domino/LICENSE`.

~~~
Copyright (c) 2011 The Mozilla Foundation.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

    Redistributions of source code must retain the above copyright
    notice, this list of conditions and the following disclaimer.

    Redistributions in binary form must reproduce the above copyright
    notice, this list of conditions and the following disclaimer in the
    documentation and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS
IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED
TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A
PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED
TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR
PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF
LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING
NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

~~~

<a id="text-19"></a>

#### text-19

First source: `vendor/kernel/node_modules/@protobufjs/aspromise/LICENSE` (9 copies; see inventory links).

~~~
Copyright (c) 2016, Daniel Wirtz  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

* Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the distribution.
* Neither the name of its author, nor the names of its contributors
  may be used to endorse or promote products derived from this software
  without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

~~~

<a id="text-27"></a>

#### text-27

First source: `vendor/kernel/node_modules/buffer-equal-constant-time/LICENSE.txt`.

~~~
Copyright (c) 2013, GoInstant Inc., a salesforce.com company
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

* Neither the name of salesforce.com, nor GoInstant, nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

~~~

<a id="text-55"></a>

#### text-55

First source: `vendor/kernel/node_modules/protobufjs/LICENSE`.

~~~
This license applies to all parts of protobuf.js except those files
either explicitly including or referencing a different license or
located in a directory containing a different LICENSE file.

---

Copyright (c) 2016, Daniel Wirtz  All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

* Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the distribution.
* Neither the name of its author, nor the names of its contributors
  may be used to endorse or promote products derived from this software
  without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

---

Code generated by the command line utilities is owned by the owner
of the input file used when generating it. This code is not
standalone and requires a support library to be linked with it. This
support library is itself covered by the above license.

~~~

<a id="text-59"></a>

#### text-59

First source: `vendor/kernel/node_modules/tslib/LICENSE.txt`.

~~~
Copyright (c) Microsoft Corporation.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
~~~


### ISC texts

<a id="text-41"></a>

#### text-41

First source: `vendor/kernel/node_modules/isexe/LICENSE` (3 copies; see inventory links).

~~~
The ISC License

Copyright (c) Isaac Z. Schlueter and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR
IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

~~~


### Other texts

- Shared text: [text-15](#text-15)
<a id="text-23"></a>

#### text-23

First source: `vendor/kernel/node_modules/argparse/LICENSE`.

~~~
A. HISTORY OF THE SOFTWARE
==========================

Python was created in the early 1990s by Guido van Rossum at Stichting
Mathematisch Centrum (CWI, see http://www.cwi.nl) in the Netherlands
as a successor of a language called ABC.  Guido remains Python's
principal author, although it includes many contributions from others.

In 1995, Guido continued his work on Python at the Corporation for
National Research Initiatives (CNRI, see http://www.cnri.reston.va.us)
in Reston, Virginia where he released several versions of the
software.

In May 2000, Guido and the Python core development team moved to
BeOpen.com to form the BeOpen PythonLabs team.  In October of the same
year, the PythonLabs team moved to Digital Creations, which became
Zope Corporation.  In 2001, the Python Software Foundation (PSF, see
https://www.python.org/psf/) was formed, a non-profit organization
created specifically to own Python-related Intellectual Property.
Zope Corporation was a sponsoring member of the PSF.

All Python releases are Open Source (see http://www.opensource.org for
the Open Source Definition).  Historically, most, but not all, Python
releases have also been GPL-compatible; the table below summarizes
the various releases.

    Release         Derived     Year        Owner       GPL-
                    from                                compatible? (1)

    0.9.0 thru 1.2              1991-1995   CWI         yes
    1.3 thru 1.5.2  1.2         1995-1999   CNRI        yes
    1.6             1.5.2       2000        CNRI        no
    2.0             1.6         2000        BeOpen.com  no
    1.6.1           1.6         2001        CNRI        yes (2)
    2.1             2.0+1.6.1   2001        PSF         no
    2.0.1           2.0+1.6.1   2001        PSF         yes
    2.1.1           2.1+2.0.1   2001        PSF         yes
    2.1.2           2.1.1       2002        PSF         yes
    2.1.3           2.1.2       2002        PSF         yes
    2.2 and above   2.1.1       2001-now    PSF         yes

Footnotes:

(1) GPL-compatible doesn't mean that we're distributing Python under
    the GPL.  All Python licenses, unlike the GPL, let you distribute
    a modified version without making your changes open source.  The
    GPL-compatible licenses make it possible to combine Python with
    other software that is released under the GPL; the others don't.

(2) According to Richard Stallman, 1.6.1 is not GPL-compatible,
    because its license has a choice of law clause.  According to
    CNRI, however, Stallman's lawyer has told CNRI's lawyer that 1.6.1
    is "not incompatible" with the GPL.

Thanks to the many outside volunteers who have worked under Guido's
direction to make these releases possible.


B. TERMS AND CONDITIONS FOR ACCESSING OR OTHERWISE USING PYTHON
===============================================================

PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2
--------------------------------------------

1. This LICENSE AGREEMENT is between the Python Software Foundation
("PSF"), and the Individual or Organization ("Licensee") accessing and
otherwise using this software ("Python") in source or binary form and
its associated documentation.

2. Subject to the terms and conditions of this License Agreement, PSF hereby
grants Licensee a nonexclusive, royalty-free, world-wide license to reproduce,
analyze, test, perform and/or display publicly, prepare derivative works,
distribute, and otherwise use Python alone or in any derivative version,
provided, however, that PSF's License Agreement and PSF's notice of copyright,
i.e., "Copyright (c) 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010,
2011, 2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020 Python Software Foundation;
All Rights Reserved" are retained in Python alone or in any derivative version
prepared by Licensee.

3. In the event Licensee prepares a derivative work that is based on
or incorporates Python or any part thereof, and wants to make
the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to Python.

4. PSF is making Python available to Licensee on an "AS IS"
basis.  PSF MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, PSF MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

5. PSF SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON,
OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. Nothing in this License Agreement shall be deemed to create any
relationship of agency, partnership, or joint venture between PSF and
Licensee.  This License Agreement does not grant permission to use PSF
trademarks or trade name in a trademark sense to endorse or promote
products or services of Licensee, or any third party.

8. By copying, installing or otherwise using Python, Licensee
agrees to be bound by the terms and conditions of this License
Agreement.


BEOPEN.COM LICENSE AGREEMENT FOR PYTHON 2.0
-------------------------------------------

BEOPEN PYTHON OPEN SOURCE LICENSE AGREEMENT VERSION 1

1. This LICENSE AGREEMENT is between BeOpen.com ("BeOpen"), having an
office at 160 Saratoga Avenue, Santa Clara, CA 95051, and the
Individual or Organization ("Licensee") accessing and otherwise using
this software in source or binary form and its associated
documentation ("the Software").

2. Subject to the terms and conditions of this BeOpen Python License
Agreement, BeOpen hereby grants Licensee a non-exclusive,
royalty-free, world-wide license to reproduce, analyze, test, perform
and/or display publicly, prepare derivative works, distribute, and
otherwise use the Software alone or in any derivative version,
provided, however, that the BeOpen Python License is retained in the
Software, alone or in any derivative version prepared by Licensee.

3. BeOpen is making the Software available to Licensee on an "AS IS"
basis.  BEOPEN MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, BEOPEN MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF THE SOFTWARE WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

4. BEOPEN SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF THE
SOFTWARE FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS
AS A RESULT OF USING, MODIFYING OR DISTRIBUTING THE SOFTWARE, OR ANY
DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

5. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

6. This License Agreement shall be governed by and interpreted in all
respects by the law of the State of California, excluding conflict of
law provisions.  Nothing in this License Agreement shall be deemed to
create any relationship of agency, partnership, or joint venture
between BeOpen and Licensee.  This License Agreement does not grant
permission to use BeOpen trademarks or trade names in a trademark
sense to endorse or promote products or services of Licensee, or any
third party.  As an exception, the "BeOpen Python" logos available at
http://www.pythonlabs.com/logos.html may be used according to the
permissions granted on that web page.

7. By copying, installing or otherwise using the software, Licensee
agrees to be bound by the terms and conditions of this License
Agreement.


CNRI LICENSE AGREEMENT FOR PYTHON 1.6.1
---------------------------------------

1. This LICENSE AGREEMENT is between the Corporation for National
Research Initiatives, having an office at 1895 Preston White Drive,
Reston, VA 20191 ("CNRI"), and the Individual or Organization
("Licensee") accessing and otherwise using Python 1.6.1 software in
source or binary form and its associated documentation.

2. Subject to the terms and conditions of this License Agreement, CNRI
hereby grants Licensee a nonexclusive, royalty-free, world-wide
license to reproduce, analyze, test, perform and/or display publicly,
prepare derivative works, distribute, and otherwise use Python 1.6.1
alone or in any derivative version, provided, however, that CNRI's
License Agreement and CNRI's notice of copyright, i.e., "Copyright (c)
1995-2001 Corporation for National Research Initiatives; All Rights
Reserved" are retained in Python 1.6.1 alone or in any derivative
version prepared by Licensee.  Alternately, in lieu of CNRI's License
Agreement, Licensee may substitute the following text (omitting the
quotes): "Python 1.6.1 is made available subject to the terms and
conditions in CNRI's License Agreement.  This Agreement together with
Python 1.6.1 may be located on the Internet using the following
unique, persistent identifier (known as a handle): 1895.22/1013.  This
Agreement may also be obtained from a proxy server on the Internet
using the following URL: http://hdl.handle.net/1895.22/1013".

3. In the event Licensee prepares a derivative work that is based on
or incorporates Python 1.6.1 or any part thereof, and wants to make
the derivative work available to others as provided herein, then
Licensee hereby agrees to include in any such work a brief summary of
the changes made to Python 1.6.1.

4. CNRI is making Python 1.6.1 available to Licensee on an "AS IS"
basis.  CNRI MAKES NO REPRESENTATIONS OR WARRANTIES, EXPRESS OR
IMPLIED.  BY WAY OF EXAMPLE, BUT NOT LIMITATION, CNRI MAKES NO AND
DISCLAIMS ANY REPRESENTATION OR WARRANTY OF MERCHANTABILITY OR FITNESS
FOR ANY PARTICULAR PURPOSE OR THAT THE USE OF PYTHON 1.6.1 WILL NOT
INFRINGE ANY THIRD PARTY RIGHTS.

5. CNRI SHALL NOT BE LIABLE TO LICENSEE OR ANY OTHER USERS OF PYTHON
1.6.1 FOR ANY INCIDENTAL, SPECIAL, OR CONSEQUENTIAL DAMAGES OR LOSS AS
A RESULT OF MODIFYING, DISTRIBUTING, OR OTHERWISE USING PYTHON 1.6.1,
OR ANY DERIVATIVE THEREOF, EVEN IF ADVISED OF THE POSSIBILITY THEREOF.

6. This License Agreement will automatically terminate upon a material
breach of its terms and conditions.

7. This License Agreement shall be governed by the federal
intellectual property law of the United States, including without
limitation the federal copyright law, and, to the extent such
U.S. federal law does not apply, by the law of the Commonwealth of
Virginia, excluding Virginia's conflict of law provisions.
Notwithstanding the foregoing, with regard to derivative works based
on Python 1.6.1 that incorporate non-separable material that was
previously distributed under the GNU General Public License (GPL), the
law of the Commonwealth of Virginia shall govern this License
Agreement only as to issues arising under or with respect to
Paragraphs 4, 5, and 7 of this License Agreement.  Nothing in this
License Agreement shall be deemed to create any relationship of
agency, partnership, or joint venture between CNRI and Licensee.  This
License Agreement does not grant permission to use CNRI trademarks or
trade name in a trademark sense to endorse or promote products or
services of Licensee, or any third party.

8. By clicking on the "ACCEPT" button where indicated, or by copying,
installing or otherwise using Python 1.6.1, Licensee agrees to be
bound by the terms and conditions of this License Agreement.

        ACCEPT


CWI LICENSE AGREEMENT FOR PYTHON 0.9.0 THROUGH 1.2
--------------------------------------------------

Copyright (c) 1991 - 1995, Stichting Mathematisch Centrum Amsterdam,
The Netherlands.  All rights reserved.

Permission to use, copy, modify, and distribute this software and its
documentation for any purpose and without fee is hereby granted,
provided that the above copyright notice appear in all copies and that
both that copyright notice and this permission notice appear in
supporting documentation, and that the name of Stichting Mathematisch
Centrum or CWI not be used in advertising or publicity pertaining to
distribution of the software without specific, written prior
permission.

STICHTING MATHEMATISCH CENTRUM DISCLAIMS ALL WARRANTIES WITH REGARD TO
THIS SOFTWARE, INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS, IN NO EVENT SHALL STICHTING MATHEMATISCH CENTRUM BE LIABLE
FOR ANY SPECIAL, INDIRECT OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT
OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

~~~

<a id="text-34"></a>

#### text-34

First source: `vendor/kernel/node_modules/fast-sha256/LICENSE`.

~~~
This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <http://unlicense.org>

~~~

