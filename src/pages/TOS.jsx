import { useLocation } from "react-router-dom";
import Skeleton from "../layouts/Skeleton.jsx";
import Header from "../components/Header.jsx";
import TosSections from "../components/TosSections.jsx";
import SideNavigation from "../components/SideNavigation.jsx";
import { PROGRAM_HEAD, DEAN, INSTRUCTOR } from "../constants/users.js";

const TOS = () => {
    const location = useLocation();
    let fallbackRole = 'instructor';
    try {
        const stored = (window.sessionStorage.getItem('lpms.activeRole') || '').toLowerCase();
        if (stored === 'dean') fallbackRole = 'dean';
        else if (stored.includes('program')) fallbackRole = 'program-head';
    } catch {
        // ignore storage errors
    }
    const role = location.state?.role || fallbackRole;
    const headerRole = role === 'dean' ? 'Dean' : role === 'program-head' ? 'Program Head' : 'Instructor';
    const headerName = role === 'dean' ? DEAN.header : role === 'program-head' ? PROGRAM_HEAD.header : INSTRUCTOR.header;
    const headerDepartment = role === 'dean' ? DEAN.department : undefined;
    const navMode = role === 'dean' ? 'dean' : role === 'program-head' ? 'program-head' : 'instructor';

    return (
        <Skeleton
            header={<Header role={headerRole} department={headerDepartment} name={headerName} />}
            content={<TosSections role={role} />}
            nav={<SideNavigation mode={navMode} />}
        />
    );
};
export default TOS;