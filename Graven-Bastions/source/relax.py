"""Constrained, local post-MC overhang correction. No voxel sweep or global fill."""
import numpy as np

TARGET=-np.sin(np.deg2rad(44.2))


def normals(v,f):
    t=v[f];n=np.cross(t[:,1]-t[:,0],t[:,2]-t[:,0]);a=np.linalg.norm(n,axis=1)
    return n,a


def relax_interior(v,f,max_move=.45,iterations=20):
    """Iterative projected constraints on Z displacements of bad facets only.
    Preserve XY and collar/bottom. For each facet, its XY signed projected area
    is constant when adjusting Z. For downward facets the 44.2° target is a
    lower bound on the norm of the horizontal cross-product. Linearize along
    the current horizontal normal and project the violated constraint. Accept
    a step only if total violation decreases and no facet degenerates/flips.
    A remaining violation is deliberately left for the hard STL gate to reject.
    """
    v=np.asarray(v,dtype=np.float64).copy();orig=v.copy();f=np.asarray(f)
    movable=(np.max(np.abs(v[:,:2]),axis=1)<53.9)&(v[:,2]>2.65)
    def score(p):
        n,a=normals(p,f);z=n[:,2]/np.maximum(a,1e-30)
        active=np.all(movable[f],axis=1)
        bad=active&(z<TARGET)
        return n,a,z,bad,float(np.sum((np.minimum(0.,z[active]-TARGET))**2))
    n,a,z,bad,loss=score(v);initial=int(bad.sum());accepted=0
    for _ in range(iterations):
        if not bad.any():break
        idx=np.flatnonzero(bad);ids=f[idx];t=v[ids];nr=n[idx];horizontal=np.linalg.norm(nr[:,:2],axis=1)
        # d(n_x,n_y)/d(z0,z1,z2) using oriented cross-product coefficients.
        e1=t[:,1,:2]-t[:,0,:2];e2=t[:,2,:2]-t[:,0,:2]
        d1=np.column_stack([-e2[:,1],e2[:,0]]);d2=np.column_stack([e1[:,1],-e1[:,0]])
        derivatives=np.stack([-d1-d2,d1,d2],axis=1)
        direction=np.divide(nr[:,:2],horizontal[:,None],out=np.zeros_like(nr[:,:2]),where=horizontal[:,None]>1e-14)
        # A perfectly horizontal underside cannot be repaired by a tiny z shift
        # reliably. Use the strongest geometric gradient to attempt a bounded tilt.
        flat=horizontal<=1e-14
        if np.any(flat):
            pick=np.argmax(np.linalg.norm(derivatives[flat],axis=2),axis=1)
            dv=derivatives[flat][np.arange(flat.sum()),pick]
            direction[flat]=dv/np.maximum(np.linalg.norm(dv,axis=1)[:,None],1e-14)
        g=np.einsum('nij,nj->ni',derivatives,direction)
        need=(-nr[:,2])/np.tan(np.deg2rad(44.0))-horizontal
        step=g*(np.maximum(need,0)/np.maximum(np.sum(g*g,axis=1),1e-20))[:,None]
        delta=np.zeros(len(v));count=np.zeros(len(v))
        np.add.at(delta,ids.ravel(),step.ravel());np.add.at(count,ids.ravel(),1.)
        delta/=np.maximum(count,1.);delta[~movable]=0
        improved=False
        for scale in (1.,.5,.25,.1):
            trial=v.copy();trial[:,2]=np.maximum(2.2,np.clip(v[:,2]+scale*delta,orig[:,2]-max_move,orig[:,2]+max_move))
            trial[~movable]=orig[~movable]
            nn,aa,zz,bb,ll=score(trial)
            if ll<loss-1e-12 and np.all(aa>1e-13) and np.all(np.einsum('ij,ij->i',nn,n)>0):
                v,n,a,z,bad,loss=trial,nn,aa,zz,bb,ll;accepted+=1;improved=True;break
        if not improved:break
    # A simultaneous step can be blocked by a single nearly collinear facet.
    # Fall back to bounded Gauss-Seidel moves in the violated neighborhood,
    # evaluating only the adjacent triangles before accepting each move.
    local_moves=0
    if bad.any():
        flat=f.ravel();order=np.argsort(flat,kind='stable');counts=np.bincount(flat,minlength=len(v));starts=np.r_[0,np.cumsum(counts)]
        for _ in range(3):
            n,a,z,bad,loss=score(v)
            if not bad.any():break
            ids=np.unique(f[bad]);moved=0
            for vid in ids:
                if not movable[vid]:continue
                adjacent=np.unique(order[starts[vid]:starts[vid+1]]//3)
                faces=f[adjacent];nn,aa=normals(v,faces);oldz=nn[:,2]/np.maximum(aa,1e-30)
                active=np.all(movable[faces],axis=1)
                oldloss=float(np.sum(np.minimum(0.,oldz[active]-TARGET)**2))
                if oldloss<1e-12:continue
                before=v[vid,2];best=before;bestloss=oldloss
                for shift in (-.20,-.10,-.04,.04,.10,.20):
                    zz=float(np.clip(before+shift,orig[vid,2]-max_move,orig[vid,2]+max_move))
                    v[vid,2]=zz;tn,ta=normals(v,faces)
                    if np.any(ta<=1e-13) or np.any(np.einsum('ij,ij->i',tn,nn)<=0):continue
                    nz=tn[:,2]/ta
                    l=float(np.sum(np.minimum(0.,nz[active]-TARGET)**2))
                    if l<bestloss-1e-10:best,bestloss=zz,l
                v[vid,2]=best
                if best!=before:moved+=1
            local_moves+=moved
            if not moved:break
        n,a,z,bad,loss=score(v)
    return v,{'local_vertex_moves':local_moves,'initial_interior_gt_44_2':initial,'remaining_interior_gt_44_2':int(bad.sum()),'accepted_iterations':accepted,'max_vertex_displacement_mm':float(np.max(np.abs(v-orig)))}
