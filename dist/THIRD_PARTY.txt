# Third-party sources and notices

LoadCalc distributes its own code under MIT. Keep these source acknowledgements and applicable terms with redistributions of the relevant material. For a static-only deployment retain both LICENSE.txt and THIRD_PARTY.txt. The sources below do not endorse LoadCalc or certify its predictions.

## Engineering inputs

- The nine example motor curve rows in `motor-model.js` use the pole count, rated hp, maximum efficiency and coefficients in the EnergyPlus version 24.1.0 Engineering Reference, Air System Fans, Table 7. The reference credits US DOE MotorMaster+ data. LoadCalc selects curves, interpolates coefficients and scales the function at the rated point. See [upstream table source](https://github.com/NREL/EnergyPlus/blob/v24.1.0/doc/engineering-reference/src/simulation-models-encyclopedic-reference-002/air-system-fans.tex) and the [upstream notice](https://github.com/NREL/EnergyPlus/blob/v24.1.0/LICENSE.txt) reproduced below.
- Source of rated efficiency values: European Union, Commission Regulation (EU) 2019/1781 of 1 October 2019, Annex I, Tables 1–3, [adopted text](https://www.legislation.gov.uk/eur/2019/1781/annex/I/adopted). © European Union, 2019. LoadCalc extracts 18 selected four-pole ratings from 0.75 to 90 kW and expresses decimal commas as decimal points. Check the law applicable to your installation. The legislation.gov.uk source identifies EUR-Lex reuse under [Commission Decision 2011/833/EU](https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32011D0833) and the [EUR-Lex reuse statement](https://eur-lex.europa.eu/content/legal-notice/legal-notice.html). Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) where applicable.
- The motor handbook example uses selected efficiency values for a 40 hp motor in US Department of Energy, [Determining Electric Motor Load and Efficiency](https://www.energy.gov/sites/prod/files/2014/04/f15/10097517.pdf), Attachment C, p. 14. No handbook PDF, external study dataset or software from the referenced engineering tools is included. The validation guide links to the original studies. Its CSV examples are synthetic.

## Other materials and development tools

The overview image uses the built-in demo in an isolated Chromium profile. The stylesheet requests Barlow Condensed, Inter and Noto Sans SC from Google Fonts. This source release contains no font files. Review the applicable font licenses before adding local font files.

Playwright (Apache-2.0), PyMuPDF (AGPL-3.0 or commercial terms), pyee (MIT), greenlet (MIT and PSF-2.0) and typing-extensions (PSF-2.0) are separate tools for browser and PDF tests. The app does not import them. No Python wheels, Chromium binaries or npm packages ship here. Review the applicable terms before redistributing a test environment, particularly one containing PyMuPDF.

AI assistance was used for parts of the implementation, regression tests, release review and documentation for this development version. Source, rights and technical review remain the responsibility of the contributors and publisher.

## EnergyPlus version 24.1.0 notice

EnergyPlus, Copyright (c) 1996-2024, The Board of Trustees of the University of Illinois, The Regents of the University of California, through Lawrence Berkeley National Laboratory (subject to receipt of any required approvals from the U.S. Dept. of Energy), Oak Ridge National Laboratory, managed by UT-Battelle, Alliance for Sustainable Energy, LLC, and other contributors. All rights reserved.

NOTICE: This Software was developed under funding from the U.S. Department of Energy and the U.S. Government consequently retains certain rights. As such, the U.S. Government has been granted for itself and others acting on its behalf a paid-up, nonexclusive, irrevocable, worldwide license in the Software to reproduce, distribute copies to the public, prepare derivative works, and perform publicly and display publicly, and to permit others to do so.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

(1) Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

(2) Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

(3) Neither the name of the University of California, Lawrence Berkeley National Laboratory, the University of Illinois, U.S. Dept. of Energy nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

(4) Use of EnergyPlus(TM) Name. If Licensee (i) distributes the software in stand-alone form without changes from the version obtained under this License, or (ii) Licensee makes a reference solely to the software portion of its product, Licensee must refer to the software as "EnergyPlus version X" software, where "X" is the version number Licensee obtained under this License and may not use a different name for the software. Except as specifically required in this Section (4), Licensee shall not use in a company name, a product name, in advertising, publicity, or other promotional activities any name, trade name, trademark, logo, or other designation of "EnergyPlus", "E+", "e+" or confusingly similar designation, without the U.S. Department of Energy's prior written consent.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
