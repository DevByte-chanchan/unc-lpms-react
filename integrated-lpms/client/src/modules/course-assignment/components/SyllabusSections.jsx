
import styles from '../styles/SyllabusSections.module.sass'
import { Loading, BlockSkeleton } from './LoadingSkeleton.jsx';
import {ChevronLeft, ChevronRight, Plus, Search, Inbox} from 'react-feather';
import { Info } from 'react-feather';
import React, {useEffect, useState} from "react";
import TextField from "./TextField.jsx";
import TextArea from "./TextArea.jsx";
import {Link, useParams, useSearchParams} from "react-router-dom";
import {getSyllabusByCode} from "../data/syllabiData.js";
import TOSPreview from "../pages/TosPreview.jsx";
import SyllabusPreview from "./SyllabusPreview.jsx";

const SyllabusSections = () => {

    const [searchParams, setSearchParams] = useSearchParams();
    const selectedSection = searchParams.get('section') || 'Course Details';

    // NEW: Loading State
    const [isLoading, setIsLoading] = useState(false);

    // NEW: Effect to trigger loading whenever selectedSection changes
    useEffect(() => {
        setIsLoading(true);
        // Simulate a network request or rendering delay
        const timer = setTimeout(() => {
            setIsLoading(false);
        }, 500); // 0.5 seconds delay

        return () => clearTimeout(timer);
    }, [selectedSection]);

    const handleSectionChange = (e) => {
        setSearchParams({ section: e.target.value })

    }

    // COURSE AND PROGRAM OUTCOME ALIGNMENT
    const courseOutcomes = [
        {
            id: 'CO1',
            description: 'Apply core concepts, theories, and principles of Human-Computer Interface (HCI) in proposing a User Interface (UI) design using Figma to translate a design brief into interactive screen layouts and UI components with a high-fidelity prototype demonstrating clarity, consistency, and appropriate use of visual hierarchy.',
            // Mappings for columns 1-9
            poMappings: ['E', '', 'I', '', '', 'E', '', '', 'I']
        },
        {
            id: 'CO2',
            description: 'User-Centered Design (UCD) principles and ISO 9241-210 standards with given user personas, contextual task flows, and feedback artifacts to develop a User Experience (UX) design that demonstrates user involvement, iterative refinement, and contextual understanding, as evaluated against established UX design criteria.',
            poMappings: ['', 'E', '', '', '', 'E', '', 'I', '']
        },
        {
            id: 'CO3',
            description: 'Construct a front-end prototype for a proposed software application by applying HCI design principles, UI/UX laws, accessibility standards, and web accessibility guidelines that demonstrate compliance with best practices in usability, inclusivity, and user engagement.',
            poMappings: ['', '', 'D', '', 'D', '', 'I', '', '']
        },
        {
            id: 'CO4',
            description: 'Justify the front-end prototype of a proposed software application based on usability testing results and user feedback by providing evidence-based rationale that addresses at least 80% of identified usability issues and aligns with user experience goals.',
            poMappings: ['D', '', '', 'E', '', '', '', 'I', '']
        },
    ];

    const _programOutcomes = ['PO1', 'PO2', 'PO3', 'PO4', 'PO5', 'PO6', 'PO7', 'PO8', 'PO9'];

    const CriteriaForm = React.lazy(() => import('../pages/CriteriaForGradingForm.jsx'));

    const { code } = useParams();
    const syllabus = getSyllabusByCode(code);

    const [isPreviewOpen, setIsPreviewOpen] = useState(false);

    const getTopicByTlaName = (tlaName) => {
        for (const topic of syllabus.topics) {
            const found = topic.tlas.find(tla => tla.tlaName === tlaName);
            if (found) return topic.title;
        }
        return "—";
    };

    const getCoIloByTlaName = (tlaName) => {
        const topic = syllabus.topics
            .find(t => t.tlas.some(tla => tla.tlaName === tlaName));

        if (!topic) return "—";

        const ilo = syllabus.ilos
            .find(i => i.topics.includes(topic.title));

        return ilo?.id || "—";
    };

    return(
        <div className={styles.container}>
            <div className={styles.navi}>
                <Link  to={`/`} className={'actionLink'} >
                    <div className={styles.return}>
                        <ChevronLeft size={22}/>
                    </div>
                </Link>


                <div className={styles['section-select']}>
                    <select value={selectedSection} onChange={handleSectionChange}>
                        <option value="Course Details">Course Details</option>
                        <option value="Course and Program Outcome Alignment">Course and Program Outcome Alignment</option>
                        <option value="References">References</option>
                        <option value="Topics">Topics & Teaching and Learning Activities</option>
                        <option value="Intended Learning Outcomes">Intended Learning Outcomes</option>
                        <option value="Assessments">Assessments</option>
                        <option value="Criteria for Grading">Criteria for Grading</option>
                    </select>
                </div>

                <div className={styles.draft}>Save as Draft</div>

                <div onClick={() => setIsPreviewOpen(true)} className={styles.submit}>Submit</div>
            </div>

            <div className={styles['dynamic-sections']}>

                {isLoading ? (
                    <Loading label="Loading the section…"><div style={{ padding: '24px 0' }}><BlockSkeleton rows={8} /></div></Loading>
                ) : (
                    <>

                        {selectedSection === 'Course Details' &&
                            <section>
                                <div className={styles.form}>
                                    <div className={styles['double-field']}>
                                        <div className={styles.colA}>
                                            <TextField
                                                initialValue={syllabus?.name || ''}
                                                disabled={true}
                                                label="Course Title"
                                            />
                                            <TextField
                                                initialValue={syllabus?.code || ''}
                                                disabled={true}
                                                label="Course Number"
                                            />
                                            <TextField
                                                initialValue={syllabus?.contact || ''}
                                                disabled={true}
                                                label="Contact Hours"
                                            />
                                            <TextField
                                                initialValue={syllabus?.prerequisites || ''}
                                                disabled={true}
                                                label="Prerequisites"
                                            />
                                            <TextField
                                                initialValue={syllabus?.year || ''}
                                                disabled={true}
                                                label="Year Level"
                                            />

                                        </div>
                                        <div className={styles.colB}>
                                            <TextField
                                                initialValue={syllabus?.revision || '0'}
                                                disabled={true}
                                                label="Syllabus Revision No"
                                            />
                                            <TextField
                                                initialValue={syllabus?.credits || ''}
                                                disabled={true}
                                                label="Credit"
                                            />
                                            <TextField
                                                initialValue={syllabus?.class || ''}
                                                disabled={true}
                                                label="Classification/Field"
                                            />
                                            <TextField
                                                initialValue={syllabus?.cmo || ''}
                                                disabled={true}
                                                label="CMO"
                                            />
                                            <TextField
                                                initialValue={syllabus?.sem || ''}
                                                disabled={true}
                                                label="Term"
                                            />
                                        </div>
                                    </div>

                                    <TextArea
                                        initialValue={syllabus?.description || ''}
                                        disabled={false}
                                        label="Course Description"
                                        rows={10}
                                    />
                                    <br/><br/><br/>
                                </div>

                            </section>
                        }

                        {selectedSection === 'Course and Program Outcome Alignment' &&

                            <section>
                                <div className={styles['cpa-container']}>

                                    <div className={styles.legend}>
                                        <p>Legend</p>
                                        <div className={styles.legends}>
                                            <p><strong>I</strong> - An Introductory Course</p>
                                            <p><strong>E</strong> - An Introductory Course</p>
                                            <p><strong>D</strong> - An Introductory Course</p>
                                        </div>
                                    </div>

                                    <table>
                                        <thead>
                                        <tr>
                                            <th className={styles['course-descrip']}>After completing the course, the student should be  able to:</th>
                                            <th width={82}>PO1 </th>
                                            <th width={82}>PO2 </th>
                                            <th width={82}>PO3 </th>
                                            <th width={82}>PO4 </th>
                                            <th width={82}>PO5 </th>
                                            <th width={82}>PO6 </th>
                                            <th width={82}>PO7 </th>
                                            <th width={82}>PO8 </th>
                                            <th width={82}>PO9 </th>
                                        </tr>
                                        </thead>

                                        <tbody>
                                        {/* Loop over each item in the courseOutcomes array */}
                                        {courseOutcomes.map((co) => (
                                            <tr key={co.id}>

                                                {/* Column 1: Course Outcome ID */}
                                                <td className={styles.courseNo}>
                                                    {co.id}
                                                </td>

                                                {/* Column 2: Description */}
                                                <td className={styles.courseDescripInput}>
                                                    <TextArea initialValue={co.description} rows={8} />
                                                </td>

                                                {/* Columns 3 onwards: The 9 dropdown options */}
                                                {[...Array(9)].map((_, poIndex) => (
                                                    <td className={styles.dropdownOptions} key={poIndex}>
                                                        {/* We use defaultValue set to the specific mapping index.
                   If the data is undefined, it falls back to " "
                */}
                                                        <select defaultValue={co.poMappings[poIndex] || " "}>
                                                            <option value=" "></option>
                                                            <option value="I">I</option>
                                                            <option value="E">E</option>
                                                            <option value="D">D</option>
                                                        </select>
                                                    </td>
                                                ))}

                                            </tr>
                                        ))}
                                        </tbody>
                                    </table>

                                </div>
                            </section>

                        }

                        {selectedSection === 'References' &&
                            <section>
                                <div className={styles['references-container']}>
                                    {/* ... HeaderA stays the same ... */}
                                    <div className={styles['references-header']}>
                                        <div className={'search-container'}>
                                            <div className={'search-bar'}>
                                                <Search size={18}/>
                                                <input placeholder={"Search reference name"} type="text"/>
                                            </div>
                                        </div>

                                        <div className={'filter-container'}>
                                            <p>Filter by <strong>Reference Type</strong>:</p>
                                            <select name="" >
                                                <option value="">Textbook</option>
                                                <option value="">Open Educational Resources</option>
                                                <option value="">Online Resources</option>
                                            </select>
                                        </div>

                                        <Link to={'/references/form/:id'}>
                                            <div className={'add-button'}>
                                                <Plus size={16} strokeWidth={3}/> Add Reference
                                            </div>
                                        </Link>
                                    </div>

                                    <table>
                                        <thead>
                                        <tr>
                                            <th width={200}>REFERENCE ID</th>
                                            <th width={400}>TITLE</th>
                                            <th className={styles.fill} ></th>
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {/* CHECK: Are there references? */}
                                        {syllabus.references && syllabus.references.length > 0 ? (
                                            syllabus.references.map((ref) => (
                                                <tr key={ref.id}>
                                                    <td width={200}>{ref.id}</td>
                                                    <td width={400}>{ref.title}</td>
                                                    <td className={styles.fill}>
                                                        <Link className={'actionLink'} to={`/references/form/${code}/${ref.id}`}>
                                                            Open <ChevronRight size={18} />
                                                        </Link>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            /* EMPTY STATE */
                                            <tr className={styles.emptyRow}>
                                                <td colSpan={3}>
                                                    <div className={styles.emptyStateContainer}>
                                                        <Inbox size={40} strokeWidth={1} />
                                                        <span>No references added yet.</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        }

                        {selectedSection === 'Topics' &&
                            <section>
                                <div className={styles['topics-container']}>
                                    <div className={styles['topics-header']}>
                                        <div className={'search-container'}>
                                            <div className={'search-bar'}>
                                                <Search size={18}/>
                                                <input placeholder={"Search topic name"} type="text"/>
                                            </div>
                                        </div>

                                        <Link to={'/topics/form/:id'}>
                                            <div className={'add-button'}>
                                                <Plus size={16} strokeWidth={3}/> Add Topic
                                            </div>
                                        </Link>
                                    </div>

                                    <table>
                                        <thead>
                                        <tr>
                                            <th width={400}>TITLE</th>
                                            <th className={styles.fill} ></th>
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {/* CHECK: Are there topics? */}
                                        {syllabus.topics && syllabus.topics.length > 0 ? (
                                            syllabus.topics.map((topic) => (
                                                <tr key={topic.id}>
                                                    <td>{topic.title}</td>
                                                    <td className={styles.fill}>
                                                        <Link className={'actionLink'} to={`/topics/form/${code}/${topic.id}`}>
                                                            Open <ChevronRight size={18}/>
                                                        </Link>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            /* EMPTY STATE */
                                            <tr className={styles.emptyRow}>
                                                <td colSpan={2}>
                                                    <div className={styles.emptyStateContainer}>
                                                        <Inbox size={40} strokeWidth={1} />
                                                        <span>No topics created yet.</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        }

                        {selectedSection === 'Intended Learning Outcomes' &&
                            <section>
                                <div className={styles['ilo-container']}>
                                    <table>
                                        <thead>
                                        <tr>
                                            <th width={400}>Entry ID</th>
                                            <th className={styles.fill} ></th>
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {/* CHECK: Are there ILOs? */}
                                        {syllabus.ilos && syllabus.ilos.length > 0 ? (
                                            syllabus.ilos.map((ilo) => (
                                                <tr key={ilo.id}>
                                                    <td>{ilo.id}</td>
                                                    <td className={styles.fill}>
                                                        <Link className={'actionLink'} to={`/ilos/form/${code}/${ilo.id}`}>
                                                            Open <ChevronRight size={18}/>
                                                        </Link>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            /* EMPTY STATE */
                                            <tr className={styles.emptyRow}>
                                                <td colSpan={2}>
                                                    <div className={styles.emptyStateContainer}>
                                                        <Inbox size={40} strokeWidth={1} />
                                                        <span>No ILOs found.</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        }

                        {selectedSection === 'Assessments' &&
                            <section>
                                <div className={styles['assessments-container']}>
                                    <div className={styles['assessments-header']}>
                                        <div className={'search-container'}>
                                            <div className={'search-bar'}>
                                                <Search size={18}/>
                                                <input placeholder={"Search TLA name"} type="text"/>
                                            </div>
                                        </div>

                                        <div className={'filter-container'}>
                                            <p>Filter by <strong>Class Phase</strong>:</p>
                                            <select name="phase">
                                                <option value="">All</option>
                                                <option value="Pre-Class">Pre-Class</option>
                                                <option value="In-Class">In-Class</option>
                                                <option value="Post-Class">Post-Class</option>
                                            </select>
                                        </div>
                                    </div>

                                    <table>
                                        <thead>
                                        <tr>
                                            <th width={150}>CO‑ILO</th>
                                            <th width={350}>TLA NAME</th>
                                            <th width={450}>TOPIC</th>
                                            <th width={200}>CLASS PHASE</th>
                                            <th className={styles.fill}></th>
                                        </tr>
                                        </thead>

                                        <tbody>
                                        {/* CHECK: Are there assessments? */}
                                        {syllabus.assessments && syllabus.assessments.length > 0 ? (
                                            syllabus.assessments.map((assessment) => (
                                                <tr key={assessment.id}>
                                                    <td width={150}>{getCoIloByTlaName(assessment.tlaName)}</td>
                                                    <td width={350}>{assessment.tlaName}</td>
                                                    <td width={450}>
                                                        {getTopicByTlaName(assessment.tlaName)}
                                                    </td>
                                                    <td width={300}>{assessment.phase}</td>
                                                    <td className={styles.fill}>
                                                        <Link className={'actionLink'} to={`/assessments/form/${code}/${assessment.id}`}>
                                                            Open <ChevronRight size={18}/>
                                                        </Link>
                                                    </td>
                                                </tr>
                                            ))
                                        ) : (
                                            /* EMPTY STATE */
                                            <tr className={styles.emptyRow}>
                                                {/* colSpan is 4 because there are 4 table headers (TLA Name, Topic, Phase, Empty HeaderA) */}
                                                <td colSpan={4}>
                                                    <div className={styles.emptyStateContainer}>
                                                        <Inbox size={40} strokeWidth={1} />
                                                        <span>No Teaching & Learning Activities added yet.</span>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                        </tbody>
                                    </table>
                                </div>
                            </section>
                        }
                        {selectedSection === 'Criteria for Grading' && (
                            <section>
                                <React.Suspense fallback={<div></div>}>
                                    <CriteriaForm syllabusCode={code} />
                                </React.Suspense>
                            </section>
                        )}

                        <SyllabusPreview
                            isOpen={isPreviewOpen}
                            onClose={() => setIsPreviewOpen(false)}
                        />
                    </>
                )}


            </div>
        </div>
    )
}

export default SyllabusSections;